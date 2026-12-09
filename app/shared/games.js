// Game & classroom plugins. Each one is a single slide element (kind 'game').
// The operator decides every result (so the live preview, the output and any second PC agree) and
// sends it to the output, which animates it. Animations only move/rotate/fade things (GPU friendly),
// sounds only play on the output, and everything respects Reduce motion.
(function (root) {
  const G = {};
  G.reduced = false;   // Settings → Reduce motion (set by the output)
  G.isOutput = false;  // true only in the output window (sounds play there)
  G.celebrate = null;  // output sets this to its full-screen confetti
  const rnd = n => Math.floor(Math.random() * n);
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const COLORS = ['#e0457b', '#3d7bfd', '#1d8a4f', '#f5a623', '#9b5de5', '#20b2aa', '#c4322b', '#6c7a89'];
  const FONT = '"Segoe UI", system-ui, sans-serif';
  const px = v => Math.round(v) + 'px';
  const reduced = el => G.reduced || !!(el && el.reducedMotion);
  const isLive = opts => !!(opts && opts.live);
  const animOK = (el, opts) => isLive(opts) && !reduced(el);
  // One look for every counter: −10 −5 −1 [value] +1 +5 +10. `set` lets the operator click the value and type an exact number.
  const steps = (op, args, key, list) => list.map(n => ({ label: (n > 0 ? '+' : '−') + Math.abs(n), op, args: Object.assign({}, args, { [key]: n }), primary: n === 1 }));
  const STEPS = [-5, -1, 1, 5], STEPS10 = [-10, -5, -1, 1, 5, 10];
  const splitPair = s => String(s || '').split('|').map(x => x.trim());

  // ---------- small helpers ----------
  function mk(tag, style, parent, text) {
    const e = document.createElement(tag);
    if (style) e.style.cssText = style;
    if (text !== undefined && text !== null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function hex(c) { let m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || ''); if (!m) return [61, 123, 253]; let s = m[1]; if (s.length === 3) s = s.replace(/./g, x => x + x); const n = parseInt(s, 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  // k > 0 lightens, k < 0 darkens
  const shade = (c, k) => 'rgb(' + hex(c).map(v => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))).join(',') + ')';
  const alpha = (c, a) => 'rgba(' + hex(c).join(',') + ',' + a + ')';
  const glass = r => `background:linear-gradient(180deg,rgba(255,255,255,.15),rgba(255,255,255,.05));border:1px solid rgba(255,255,255,.16);border-radius:${px(r)};box-shadow:0 30px 80px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.18)`;
  const title = (box, el, size) => el.title ? mk('div', `font:800 ${px(el.h * (size || 0.072))} ${FONT};letter-spacing:.01em;text-align:center;max-width:90%;margin-bottom:${px(el.h * 0.035)};text-shadow:0 6px 30px rgba(0,0,0,.45)`, box, el.title) : null;
  const ease = { out3: k => 1 - Math.pow(1 - k, 3), out4: k => 1 - Math.pow(1 - k, 4), out5: k => 1 - Math.pow(1 - k, 5), inOut: k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2 };
  // requestAnimationFrame tween; returns a cancel function
  function tween(dur, fn, done, e) {
    const t0 = performance.now(); let id = 0, stop = false; const f = e || ease.out3;
    const step = now => { if (stop) return; const k = Math.min(1, (now - t0) / dur); fn(f(k), k); if (k < 1) id = requestAnimationFrame(step); else if (done) done(); };
    id = requestAnimationFrame(step);
    return () => { stop = true; cancelAnimationFrame(id); };
  }
  const anim = (node, frames, o) => node && node.animate ? node.animate(frames, o) : null;
  const pop = (node, big, dur) => anim(node, [{ transform: 'scale(1)' }, { transform: `scale(${big || 1.15})` }, { transform: 'scale(1)' }], { duration: dur || 420, easing: 'cubic-bezier(.2,1.4,.4,1)' });
  const shake = node => anim(node, [{ transform: 'translateX(0)' }, { transform: 'translateX(-3%)' }, { transform: 'translateX(3%)' }, { transform: 'translateX(-2%)' }, { transform: 'translateX(0)' }], { duration: 420, easing: 'ease-out' });
  const enter = (node, i, from) => anim(node, [{ opacity: 0, transform: from || 'translateY(40px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: (i || 0) * 70, easing: 'cubic-bezier(.2,.9,.3,1.1)', fill: 'backwards' });
  const cheer = (el, opts) => { if (animOK(el, opts) && el.confetti !== false && G.celebrate) G.celebrate(); };
  const svg = (inner, vb, style) => `<svg viewBox="${vb || '0 0 24 24'}" width="100%" height="100%" style="display:block;${style || ''}">${inner}</svg>`;
  const ICON = {
    crown: '<path d="M3 8l4.6 4L12 5l4.4 7L21 8l-1.8 11H4.8z" fill="#ffd76a" stroke="#c99a25" stroke-width=".8" stroke-linejoin="round"/>',
    heart: '<path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.9 4.5 6.6 4.5c2.2 0 3.6 1.3 4.4 2.6.8-1.3 2.2-2.6 4.4-2.6 3.7 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21z" fill="#ff4d6d"/><path d="M7 7.5c-1.6.3-2.6 1.8-2.3 3.4" stroke="#fff" stroke-opacity=".5" stroke-width="1.3" fill="none" stroke-linecap="round"/>',
    check: '<path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
  };

  // ---------- sounds (output only; tiny synthesised effects, no files) ----------
  let AC = null;
  G.sfx = (name, el) => {
    if (!G.isOutput || (el && el.sound === false)) return;
    try { AC = AC || new AudioContext(); } catch (e) { return; }
    const c = AC, t = c.currentTime;
    const tone = (f, d, type, vol, at, to) => {
      const o = c.createOscillator(), g = c.createGain(), s = t + (at || 0);
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, s); if (to) o.frequency.exponentialRampToValueAtTime(to, s + d);
      g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol || 0.1, s + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, s + d);
      o.connect(g).connect(c.destination); o.start(s); o.stop(s + d + 0.03);
    };
    const noise = (d, vol, at, freq, q) => {
      const len = Math.ceil(c.sampleRate * d), b = c.createBuffer(1, len, c.sampleRate), ch = b.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq || 2000; f.Q.value = q || 1; g.gain.value = vol || 0.2;
      s.connect(f).connect(g).connect(c.destination); s.start(t + (at || 0));
    };
    switch (name) {
      case 'tick': tone(1900, 0.03, 'triangle', 0.05); break;
      case 'soft': tone(1200, 0.05, 'sine', 0.05); break;
      case 'pop': tone(420, 0.12, 'sine', 0.13, 0, 900); break;
      case 'ding': tone(1318.5, 0.7, 'sine', 0.11); tone(2637, 0.35, 'sine', 0.03); break;
      case 'win': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, 'sine', 0.1, i * 0.085)); break;
      case 'buzz': tone(150, 0.45, 'sawtooth', 0.06); tone(155, 0.45, 'square', 0.03); break;
      case 'whoosh': noise(0.4, 0.3, 0, 900, 0.7); break;
      case 'flip': noise(0.09, 0.3, 0, 2600, 1.2); break;
      case 'rattle': for (let i = 0; i < 7; i++) noise(0.05, 0.35, i * 0.08 + Math.random() * 0.03, 2600 + rnd(1200), 2); break;
      case 'boom': noise(0.7, 0.45, 0, 260, 0.8); tone(90, 0.45, 'sine', 0.1, 0, 45); break;
      case 'alarm': for (let i = 0; i < 3; i++) { tone(880, 0.18, 'square', 0.05, i * 0.28); tone(660, 0.18, 'square', 0.05, i * 0.28 + 0.14); } break;
    }
  };

  // ---------- soft moving colour glow behind every game ----------
  function backdrop(box, el, opts, cols) {
    if (el.backdrop === false) return;
    const b = mk('div', 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0', box);
    const c = cols || ['#3d7bfd', '#e0457b', '#20b2aa'];
    const pos = [[-18, -35], [52, 8], [14, 52]];
    const blobs = c.slice(0, 3).map((col, i) => mk('div', `position:absolute;width:${px(el.w * 0.72)};height:${px(el.w * 0.72)};left:${pos[i][0]}%;top:${pos[i][1]}%;border-radius:50%;background:radial-gradient(circle,${alpha(col, 0.42)} 0%,${alpha(col, 0)} 66%);will-change:transform`, b));
    if (animOK(el, opts)) blobs.forEach((n, i) => anim(n, [{ transform: 'translate3d(0,0,0) scale(1)' }, { transform: `translate3d(${[9, -11, 7][i]}%,${[7, 9, -9][i]}%,0) scale(1.18)` }], { duration: 15000 + i * 4000, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' }));
    mk('div', 'position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 50%,rgba(0,0,0,.42) 100%)', b);
  }

  // The Background layer (element kind 'backdrop'): a colour plus, optionally, the same moving glow.
  G.drawBackdrop = (box, el, opts) => {
    box.style.overflow = 'hidden';
    box.style.background = el.fill || 'transparent'; // no colour = just the glow, over the slide background
    if (el.glow) backdrop(box, Object.assign({}, el, { backdrop: true }), opts || {}, el.colors && el.colors.length ? el.colors : null);
  };

  // ---------- slot-machine reel (random number, random letter) ----------
  function reel(parent, symbols, fs, w, reps) {
    reps = reps || 4;
    const cellH = fs * 1.2, N = symbols.length, off = cellH * 0.3;
    const fade = 'linear-gradient(180deg,transparent 0%,#000 28%,#000 72%,transparent 100%)';
    const win = mk('div', `position:relative;flex:none;width:${px(w)};height:${px(cellH * 1.6)};overflow:hidden;border-radius:${px(fs * 0.16)};background:linear-gradient(180deg,rgba(0,0,0,.45),rgba(255,255,255,.05) 38%,rgba(255,255,255,.05) 62%,rgba(0,0,0,.45));box-shadow:inset 0 0 0 1px rgba(255,255,255,.14),inset 0 ${px(fs * 0.05)} ${px(fs * 0.15)} rgba(0,0,0,.35);-webkit-mask-image:${fade};mask-image:${fade}`, parent);
    const strip = mk('div', 'position:absolute;left:0;right:0;top:0', win);
    const frag = document.createDocumentFragment();
    for (let r = 0; r < reps; r++) for (const s of symbols) mk('div', `height:${px(cellH)};display:flex;align-items:center;justify-content:center;font:800 ${px(fs)} ${FONT};font-variant-numeric:tabular-nums;line-height:1`, frag, s);
    strip.appendChild(frag);
    let pos = 0, cancel = null;
    const set = p => { pos = p; strip.style.transform = `translate3d(0,${(-p * cellH + off).toFixed(2)}px,0)`; };
    return {
      win, set,
      spin(idx, dur, onTick, done) {
        if (cancel) cancel();
        const start = ((pos % N) + N) % N, end = (reps - 1) * N + idx;
        set(start); let last = Math.round(start);
        cancel = tween(dur, k => { const p = start + (end - start) * k; set(p); const f = Math.round(p); if (f !== last) { last = f; if (onTick) onTick(); } }, () => { cancel = null; if (done) done(); }, ease.out4);
      },
      stop() { if (cancel) cancel(); }
    };
  }

  // =====================================================================
  // GAMES
  // =====================================================================

  // ---------------- Scoreboard ----------------
  const scoreboard = {
    name: 'Scoreboard', icon: 'trophy', cat: 'Games', bg: '#0b1f3a', setupFirst: true, accent: ['#3d7bfd', '#e0457b', '#f5a623'],
    desc: 'Team scores you change from the control screen, with the leader lifted and crowned — house points, quizzes, carnivals.',
    defaults: () => ({ title: 'Scores', teams: [{ name: 'Team 1', color: COLORS[0], score: 0 }, { name: 'Team 2', color: COLORS[1], score: 0 }, { name: 'Team 3', color: COLORS[2], score: 0 }, { name: 'Team 4', color: COLORS[3], score: 0 }] }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'teams', label: 'Teams (one per line)', type: 'teams' }],
    controls: el => [
      ...el.teams.map((t, i) => ({ label: t.name, value: t.score, color: t.color, set: { op: 'add', args: { t: i }, key: 'n' }, buttons: steps('add', { t: i }, 'n', STEPS10) })),
      { buttons: [{ label: 'Reset scores', op: 'reset', confirm: 'Set every score back to 0?' }] }
    ],
    apply(el, op, a) { if (op === 'add') el.teams[a.t].score = clamp(el.teams[a.t].score + a.n, -999, 99999); if (op === 'reset') el.teams.forEach(t => t.score = 0); return { t: a && a.t, n: a && a.n }; },
    render(box, el, opts) {
      title(box, el);
      const row = mk('div', `display:flex;gap:${px(el.w * 0.02)};justify-content:center;align-items:flex-end;width:92%;margin-top:${px(el.h * 0.04)}`, box);
      const base = '0 30px 80px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.18)';
      const cards = el.teams.map((t, i) => {
        const card = mk('div', `position:relative;flex:1;min-width:0;max-width:${px(el.w * 0.24)};${glass(el.h * 0.032)};overflow:hidden;text-align:center;transition:transform .6s cubic-bezier(.2,1.25,.4,1),box-shadow .6s`, row);
        const head = mk('div', `position:relative;background:linear-gradient(180deg,${shade(t.color, 0.08)},${shade(t.color, -0.2)});padding:${px(el.h * 0.022)} ${px(el.h * 0.06)};font:800 ${px(el.h * 0.045)} ${FONT};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 10px rgba(0,0,0,.3)`, card, t.name);
        const crown = mk('div', `position:absolute;right:${px(el.h * 0.014)};top:50%;width:${px(el.h * 0.05)};height:${px(el.h * 0.05)};margin-top:${px(-el.h * 0.025)};opacity:0;transform:scale(.4) rotate(-25deg);transition:opacity .4s,transform .6s cubic-bezier(.2,1.6,.4,1)`, head);
        crown.innerHTML = svg(ICON.crown);
        const num = mk('div', `font:800 ${px(el.h * 0.2)} ${FONT};padding:${px(el.h * 0.035)} 0 ${px(el.h * 0.02)};font-variant-numeric:tabular-nums;line-height:1`, card, String(t.score));
        const track = mk('div', `height:${px(el.h * 0.012)};margin:0 ${px(el.h * 0.035)} ${px(el.h * 0.035)};border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden`, card);
        const bar = mk('div', `height:100%;background:linear-gradient(90deg,${shade(t.color, 0.15)},${t.color});border-radius:99px;transform-origin:left;transform:scaleX(0);transition:transform .7s cubic-bezier(.2,.9,.3,1)`, track);
        if (animOK(el, opts) && !opts.again) enter(card, i);
        return { card, num, bar, crown, shown: t.score, stop: null };
      });
      const paint = (m, animate) => {
        const scores = m.teams.map(t => t.score), mx = Math.max(1, ...scores), top = Math.max(...scores);
        const leaders = scores.filter(s => s === top).length;
        m.teams.forEach((t, i) => {
          const c = cards[i]; if (!c) return;
          c.bar.style.transform = `scaleX(${Math.max(0, t.score) / mx})`;
          const lead = top > 0 && t.score === top && leaders < m.teams.length;
          c.card.style.transform = lead ? `translateY(${px(-el.h * 0.03)})` : 'none';
          c.card.style.boxShadow = lead ? `${base},0 0 0 ${px(el.h * 0.005)} ${t.color},0 0 ${px(el.h * 0.07)} ${alpha(t.color, 0.55)}` : base;
          c.crown.style.opacity = lead ? '1' : '0'; c.crown.style.transform = lead ? 'none' : 'scale(.4) rotate(-25deg)';
          if (c.shown !== t.score) {
            const from = c.shown, to = t.score; c.shown = to;
            if (c.stop) c.stop();
            if (animate) { c.stop = tween(Math.min(900, 250 + Math.abs(to - from) * 40), k => { c.num.textContent = Math.round(from + (to - from) * k); }); pop(c.num, to > from ? 1.14 : 0.92); }
            else c.num.textContent = to;
          }
        });
      };
      paint(el, false);
      return { update(n, op, info) { if (n.teams.length !== cards.length) return 'rerender'; paint(n, !reduced(n)); if (op === 'add') G.sfx(info && info.n < 0 ? 'soft' : 'pop', n); } };
    }
  };

  // ---------------- Dice (real 3D cubes) ----------------
  const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[27, 27], [50, 50], [73, 73]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]], 6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]] };
  const pipSvg = v => svg(PIPS[v].map(([x, y]) => `<circle cx="${x}" cy="${y + 1.2}" r="9.5" fill="rgba(255,255,255,.7)"/><circle cx="${x}" cy="${y}" r="9.5" fill="#1a2133"/>`).join(''), '0 0 100 100');
  const FACE_T = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 2: 'rotateY(90deg)', 5: 'rotateY(-90deg)', 3: 'rotateX(90deg)', 4: 'rotateX(-90deg)' };
  const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  const dice = {
    name: 'Dice', icon: 'dice', cat: 'Games', bg: '#0f3d2a', accent: ['#1d8a4f', '#20b2aa', '#f5a623'],
    desc: 'Roll up to four real 3D dice that tumble, bounce and land. Shows the total, and cheers for doubles.',
    defaults: () => ({ title: '', count: 2, values: [6, 6] }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'count', label: 'Number of dice', type: 'select', options: [[1, '1'], [2, '2'], [3, '3'], [4, '4']] }],
    controls: el => [{ buttons: [{ label: 'Roll', op: 'roll', primary: true, big: true }] }, { label: el.values && el.values.length ? 'Last roll: ' + el.values.join(' + ') + (el.values.length > 1 ? ' = ' + el.values.reduce((a, b) => a + b, 0) : '') : '' }],
    apply(el, op) { if (op === 'roll') el.values = Array.from({ length: clamp(+el.count || 1, 1, 4) }, () => 1 + rnd(6)); return {}; },
    render(box, el, opts) {
      title(box, el);
      const n = clamp(+el.count || 1, 1, 4), size = Math.min(el.h * 0.34, el.w * 0.62 / n);
      const vals = (el.values && el.values.length === n) ? el.values : Array(n).fill(6);
      const row = mk('div', `display:flex;gap:${px(size * 0.42)};align-items:flex-end;margin-top:${px(el.h * 0.03)}`, box);
      const dieList = vals.map((v, i) => {
        const cell = mk('div', `position:relative;width:${px(size)};height:${px(size * 1.3)};display:flex;justify-content:center`, row);
        const shadow = mk('div', `position:absolute;bottom:0;left:6%;width:88%;height:${px(size * 0.16)};border-radius:50%;background:radial-gradient(ellipse,rgba(0,0,0,.55),rgba(0,0,0,0) 70%)`, cell);
        const hop = mk('div', `width:${px(size)};height:${px(size)};perspective:${px(size * 5)}`, cell);
        const cube = mk('div', 'position:relative;width:100%;height:100%;transform-style:preserve-3d', hop);
        const h2 = size / 2;
        for (const t of ['rotateY(0deg)', 'rotateY(90deg)', 'rotateX(90deg)']) mk('div', `position:absolute;inset:${px(size * 0.03)};background:#cdd3df;transform:${t}`, cube);
        for (let f = 1; f <= 6; f++) {
          const face = mk('div', `position:absolute;inset:0;border-radius:${px(size * 0.17)};background:radial-gradient(circle at 30% 25%,#ffffff,#f1f3f8 55%,#d9dee8);box-shadow:inset 0 0 ${px(size * 0.07)} rgba(0,0,0,.16);backface-visibility:hidden;transform:${FACE_T[f]} translateZ(${px(h2)})`, cube);
          face.innerHTML = pipSvg(f);
        }
        const [ax, ay] = SHOW[v];
        const d = { cube, hop, shadow, ax: ax - 18, ay: ay + 22 }; // a slight tilt so it reads as a cube
        cube.style.transform = `rotateX(${d.ax}deg) rotateY(${d.ay}deg)`;
        if (animOK(el, opts) && !opts.again) enter(cell, i, 'translateY(-60px) scale(.8)');
        return d;
      });
      const total = mk('div', `margin-top:${px(el.h * 0.04)};font:700 ${px(el.h * 0.06)} ${FONT};min-height:1.3em;opacity:${n > 1 ? 0.9 : 0}`, box, n > 1 ? 'Total ' + vals.reduce((a, b) => a + b, 0) : '');
      return {
        update(nw, op) {
          if (op !== 'roll') return;
          if (nw.values.length !== dieList.length) return 'rerender';
          const sum = nw.values.reduce((a, b) => a + b, 0);
          const doubles = nw.values.length > 1 && nw.values.every(v => v === nw.values[0]);
          const finish = () => { total.textContent = nw.values.length > 1 ? 'Total ' + sum + (doubles ? '  ·  Doubles!' : '') : ''; pop(total, 1.12); G.sfx(doubles ? 'win' : 'pop', nw); if (doubles) cheer(nw, opts); };
          let longest = 0;
          nw.values.forEach((v, i) => {
            const d = dieList[i]; if (!d) return;
            const [tx, ty] = SHOW[v], tX = tx - 18, tY = ty + 22;
            if (reduced(nw)) { d.ax = tX; d.ay = tY; d.cube.style.transition = 'none'; d.cube.style.transform = `rotateX(${tX}deg) rotateY(${tY}deg)`; return; }
            d.ax = tX + 360 * (Math.ceil((d.ax - tX) / 360) + 2 + rnd(2));
            d.ay = tY + 360 * (Math.ceil((d.ay - tY) / 360) + 1 + rnd(2));
            const dur = 1150 + i * 160 + rnd(120); longest = Math.max(longest, dur);
            d.cube.style.transition = `transform ${dur}ms cubic-bezier(.12,.7,.25,1)`;
            d.cube.style.transform = `rotateX(${d.ax}deg) rotateY(${d.ay}deg)`;
            anim(d.hop, [{ transform: 'translateY(0)' }, { transform: `translateY(${px(-size * 0.6)})`, offset: 0.28 }, { transform: 'translateY(0)', offset: 0.55 }, { transform: `translateY(${px(-size * 0.14)})`, offset: 0.72 }, { transform: 'translateY(0)', offset: 0.86 }, { transform: 'translateY(0)' }], { duration: dur, easing: 'ease-in-out' });
            anim(d.shadow, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.55)', opacity: 0.45, offset: 0.28 }, { transform: 'scale(1)', opacity: 1, offset: 0.55 }, { transform: 'scale(.85)', offset: 0.72 }, { transform: 'scale(1)', opacity: 1 }], { duration: dur, easing: 'ease-in-out' });
          });
          if (reduced(nw)) return finish();
          total.textContent = ''; G.sfx('rattle', nw);
          setTimeout(finish, longest);
        }
      };
    }
  };

  // ---------------- Coin flip ----------------
  const coin = {
    name: 'Coin flip', icon: 'coin', cat: 'Games', bg: '#1d2440', accent: ['#f5a623', '#e0a92a', '#3d7bfd'],
    desc: 'Toss a thick golden 3D coin that spins in the air and lands. Rename the sides to anything you like.',
    defaults: () => ({ title: '', heads: 'Heads', tails: 'Tails', result: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'heads', label: 'Side 1', type: 'text' }, { key: 'tails', label: 'Side 2', type: 'text' }],
    controls: el => [{ buttons: [{ label: 'Flip', op: 'flip', primary: true, big: true }] }, { label: el.result ? 'Last flip: ' + (el.result === 'heads' ? el.heads : el.tails) : '' }],
    apply(el, op) { if (op === 'flip') { el.flips = (el.flips || 0) + 1; el.result = Math.random() < 0.5 ? 'heads' : 'tails'; } return {}; },
    render(box, el, opts) {
      title(box, el);
      const size = el.h * 0.48, T = size * 0.075;
      const air = mk('div', `width:${px(size)};height:${px(size)};perspective:${px(size * 4)};margin-top:${px(el.h * 0.02)}`, box);
      const c = mk('div', 'position:relative;width:100%;height:100%;transform-style:preserve-3d', air);
      for (let k = 0; k < 12; k++) mk('div', `position:absolute;inset:1%;border-radius:50%;background:${k % 3 ? '#b07d1c' : '#c99428'};transform:translateZ(${(-T / 2 + 1 + (T - 2) * k / 11).toFixed(2)}px)`, c);
      const face = (label, back) => {
        const f = mk('div', `position:absolute;inset:0;border-radius:50%;display:flex;align-items:center;justify-content:center;backface-visibility:hidden;background:radial-gradient(circle at 34% 28%,#fff2b8 0%,#f2c450 32%,#d9a12c 62%,#a8761a 100%);box-shadow:inset 0 0 0 ${px(size * 0.035)} rgba(255,240,190,.55),inset 0 0 0 ${px(size * 0.075)} rgba(140,95,15,.35),inset 0 0 ${px(size * 0.12)} rgba(90,60,6,.35);transform:${back ? 'rotateY(180deg) ' : ''}translateZ(${(T / 2 + 1.5).toFixed(2)}px)`, c);
        mk('div', `font:800 ${px(size * 0.15)} ${FONT};color:#5a3c06;text-align:center;padding:14%;line-height:1.05;text-shadow:0 2px 0 rgba(255,236,170,.7)`, f, label);
      };
      face(el.heads || 'Heads'); face(el.tails || 'Tails', true);
      let rot = el.result === 'tails' ? 180 : 0;
      c.style.transform = `rotateX(12deg) rotateY(${rot}deg)`;
      const shadow = mk('div', `width:${px(size * 0.8)};height:${px(size * 0.1)};margin-top:${px(el.h * 0.02)};border-radius:50%;background:radial-gradient(ellipse,rgba(0,0,0,.5),rgba(0,0,0,0) 70%)`, box);
      const res = mk('div', `margin-top:${px(el.h * 0.025)};font:800 ${px(el.h * 0.075)} ${FONT};min-height:1.2em;text-shadow:0 6px 24px rgba(0,0,0,.4)`, box, el.result ? (el.result === 'heads' ? el.heads : el.tails) : '');
      return {
        update(nw, op) {
          if (op !== 'flip') return;
          const target = nw.result === 'tails' ? 180 : 0, rd = reduced(nw);
          rot = rot - (((rot % 360) + 360) % 360) + 360 * (rd ? 1 : 6) + target;
          res.textContent = '';
          const dur = rd ? 300 : 1900;
          c.style.transition = `transform ${dur}ms cubic-bezier(.25,.6,.3,1)`;
          c.style.transform = `rotateX(12deg) rotateY(${rot}deg)`;
          if (!rd) {
            G.sfx('flip', nw);
            anim(air, [{ transform: 'translateY(0) scale(1)' }, { transform: `translateY(${px(-el.h * 0.28)}) scale(1.18)`, offset: 0.45, easing: 'ease-in' }, { transform: 'translateY(0) scale(1)', offset: 0.85, easing: 'ease-out' }, { transform: `translateY(${px(-el.h * 0.025)})`, offset: 0.93 }, { transform: 'translateY(0)' }], { duration: dur, easing: 'cubic-bezier(.3,.6,.4,1)' });
            anim(shadow, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.4)', opacity: 0.3, offset: 0.45 }, { transform: 'scale(1)', opacity: 1, offset: 0.85 }, { transform: 'scale(1)', opacity: 1 }], { duration: dur });
          }
          setTimeout(() => { res.textContent = nw.result === 'heads' ? nw.heads : nw.tails; pop(res, 1.2); G.sfx('ding', nw); }, dur);
        }
      };
    }
  };

  // ---------------- Random number (slot reels) ----------------
  const DIGITS = '0123456789'.split('');
  const number = {
    name: 'Random number', icon: 'hash', cat: 'Games', bg: '#1b1033', accent: ['#9b5de5', '#3d7bfd', '#e0457b'],
    desc: 'Slot-machine reels spin to a random number — raffles, seat numbers, door prizes. Can skip numbers already drawn.',
    defaults: () => ({ title: 'Lucky number', min: 1, max: 100, noRepeat: true, drawn: [], result: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'min', label: 'From', type: 'number' }, { key: 'max', label: 'To', type: 'number' }, { key: 'noRepeat', label: 'Don’t pick the same number twice', type: 'check' }, { key: 'confetti', label: 'Confetti with the result', type: 'check', def: true }],
    controls: el => [{ buttons: [{ label: 'Pick', op: 'pick', primary: true, big: true }, { label: 'Reset', op: 'reset' }] }, { label: (el.drawn || []).length ? 'Drawn: ' + el.drawn.slice(-8).join(', ') + (el.drawn.length > 8 ? '…' : '') : '' }],
    apply(el, op) {
      if (op === 'reset') { el.drawn = []; el.result = null; return {}; }
      const lo = Math.min(+el.min || 0, +el.max || 0), hi = Math.max(+el.min || 0, +el.max || 0);
      const pool = []; for (let i = lo; i <= hi && pool.length < 100000; i++) if (!el.noRepeat || !(el.drawn || []).includes(i)) pool.push(i);
      if (!pool.length) return { empty: true };
      el.result = pool[rnd(pool.length)]; el.drawn = (el.drawn || []).concat(el.result);
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const fs = el.h * 0.24;
      const card = mk('div', `display:flex;align-items:center;gap:${px(fs * 0.1)};padding:${px(el.h * 0.035)} ${px(el.w * 0.03)};${glass(el.h * 0.05)}`, box);
      const sub = mk('div', `margin-top:${px(el.h * 0.035)};font:600 ${px(el.h * 0.036)} ${FONT};opacity:.75;min-height:1.3em`, box);
      let reels = [];
      const subText = n => { const d = n.drawn || []; sub.textContent = d.length > 1 ? 'Already drawn: ' + d.slice(0, -1).slice(-10).join(', ') : ''; };
      const build = v => {
        card.innerHTML = ''; reels = [];
        if (v === null || v === undefined) { mk('div', `font:800 ${px(fs)} ${FONT};padding:0 ${px(fs * 0.3)};line-height:1.6`, card, '?'); return; }
        const s = String(v);
        for (const ch of s) {
          if (ch === '-') { mk('div', `font:800 ${px(fs)} ${FONT}`, card, '−'); continue; }
          const r = reel(card, DIGITS, fs, fs * 0.7, 5); r.set(+ch); r.digit = +ch; reels.push(r);
        }
      };
      build(el.result); subText(el);
      return {
        update(nw, op, info) {
          if (op === 'reset') { build(null); subText(nw); return; }
          if (op !== 'pick') return;
          if (info && info.empty) { card.innerHTML = ''; mk('div', `font:800 ${px(fs * 0.45)} ${FONT};padding:${px(fs * 0.2)}`, card, 'All drawn'); return; }
          build(nw.result); subText(nw);
          const done = () => { pop(card, 1.06); G.sfx('ding', nw); cheer(nw, opts); };
          if (reduced(nw)) return done();
          let last = 0, left = reels.length;
          reels.forEach((r, i) => { r.set(rnd(10)); r.spin(r.digit, 1500 + i * 450, () => { const t = performance.now(); if (t - last > 45) { last = t; G.sfx('tick', nw); } }, () => { if (--left === 0) done(); }); });
          if (!reels.length) done();
        }
      };
    }
  };

  // ---------------- Random letter ----------------
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const letter = {
    name: 'Random letter', icon: 'letter', cat: 'Games', bg: '#14213d', accent: ['#f5a623', '#3d7bfd', '#20b2aa'],
    desc: 'A slot reel spins to a random letter — Scattergories, alphabet games, spelling warm-ups. Can skip hard letters and repeats.',
    defaults: () => ({ title: 'Your letter is…', skipHard: true, noRepeat: true, drawn: [], result: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'skipHard', label: 'Skip Q, X and Z', type: 'check' }, { key: 'noRepeat', label: 'Don’t pick the same letter twice', type: 'check' }],
    pool: el => ALPHA.filter(l => !(el.skipHard && 'QXZ'.includes(l))),
    controls: el => [{ buttons: [{ label: 'Pick a letter', op: 'pick', primary: true, big: true }, { label: 'Reset', op: 'reset' }] }, { label: (el.drawn || []).length ? 'Drawn: ' + el.drawn.join(' ') : '' }],
    apply(el, op) {
      if (op === 'reset') { el.drawn = []; el.result = null; return {}; }
      const pool = letter.pool(el).filter(l => !el.noRepeat || !(el.drawn || []).includes(l));
      if (!pool.length) return { empty: true };
      el.result = pool[rnd(pool.length)]; el.drawn = (el.drawn || []).concat(el.result); return {};
    },
    render(box, el, opts) {
      title(box, el);
      const fs = el.h * 0.34;
      const card = mk('div', `display:flex;padding:${px(el.h * 0.035)};${glass(el.h * 0.05)}`, box);
      const r = reel(card, ALPHA, fs, fs * 1.05, 4);
      r.set(el.result ? ALPHA.indexOf(el.result) : 0);
      const cover = mk('div', `position:absolute;inset:0;display:${el.result ? 'none' : 'flex'};align-items:center;justify-content:center;font:800 ${px(fs)} ${FONT};background:#151e36;border-radius:inherit`, r.win, '?');
      const sub = mk('div', `margin-top:${px(el.h * 0.035)};font:600 ${px(el.h * 0.036)} ${FONT};opacity:.75;min-height:1.3em;letter-spacing:.2em`, box, (el.drawn || []).slice(0, -1).join(' '));
      return {
        update(nw, op, info) {
          if (op === 'reset') { cover.style.display = 'flex'; sub.textContent = ''; return; }
          if (op !== 'pick') return;
          if (info && info.empty) { cover.style.display = 'flex'; cover.textContent = '✓'; return; }
          cover.style.display = 'none'; sub.textContent = (nw.drawn || []).slice(0, -1).join(' ');
          const done = () => { pop(card, 1.08); G.sfx('ding', nw); };
          if (reduced(nw)) { r.set(ALPHA.indexOf(nw.result)); return done(); }
          let last = 0;
          r.spin(ALPHA.indexOf(nw.result), 2400, () => { const t = performance.now(); if (t - last > 45) { last = t; G.sfx('tick', nw); } }, done);
        }
      };
    }
  };

  // ---------------- Quiz ----------------
  const LETTERS = 'ABCD';
  const QCOL = ['#e0457b', '#3d7bfd', '#f5a623', '#1d8a4f'];
  const quiz = {
    name: 'Quiz question', icon: 'help', cat: 'Games', bg: '#121a33', setupFirst: true, accent: ['#3d7bfd', '#e0457b', '#f5a623'],
    desc: 'A question with up to four answers, a countdown bar with ticking and a buzzer, and a big reveal. Duplicate the slide for each question.',
    defaults: () => ({ title: '', question: 'Type your question here?', answers: ['Answer A', 'Answer B', 'Answer C', 'Answer D'], correct: 0, seconds: 20, revealed: false, timerStart: null }),
    fields: [{ key: 'question', label: 'Question', type: 'textarea' }, { key: 'answers', label: 'Answers (one per line, up to 4)', type: 'list', max: 4 }, { key: 'correct', label: 'Correct answer', type: 'answer' }, { key: 'seconds', label: 'Countdown (seconds, 0 for none)', type: 'number' }],
    controls: el => [{ buttons: [...(+el.seconds ? [{ label: 'Start countdown', op: 'timer' }] : []), { label: el.revealed ? 'Hide answer' : 'Reveal answer', op: el.revealed ? 'hide' : 'reveal', primary: !el.revealed, big: true }] }],
    apply(el, op) { if (op === 'reveal') el.revealed = true; if (op === 'hide') { el.revealed = false; el.timerStart = null; } if (op === 'timer') { el.timerStart = Date.now(); el.revealed = false; } return {}; },
    render(box, el, opts) {
      const q = mk('div', `width:86%;text-align:center;font:800 ${px(el.h * 0.066)} ${FONT};line-height:1.2;margin-bottom:${px(el.h * 0.045)};padding:${px(el.h * 0.035)} ${px(el.w * 0.03)};${glass(el.h * 0.03)}`, box, el.question || '');
      const grid = mk('div', `display:grid;grid-template-columns:1fr 1fr;gap:${px(el.h * 0.025)};width:86%`, box);
      const ans = (el.answers || []).slice(0, 4);
      const tiles = ans.map((a, i) => {
        const t = mk('div', `position:relative;display:flex;align-items:center;gap:${px(el.h * 0.025)};background:linear-gradient(135deg,${shade(QCOL[i], 0.1)},${shade(QCOL[i], -0.18)});border-radius:${px(el.h * 0.028)};padding:${px(el.h * 0.025)} ${px(el.h * 0.03)};font:700 ${px(el.h * 0.046)} ${FONT};min-height:${px(el.h * 0.12)};box-shadow:0 14px 40px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.25);transition:opacity .45s,transform .55s cubic-bezier(.2,1.3,.4,1),filter .45s,box-shadow .45s`, grid);
        const badge = mk('span', `flex:none;width:${px(el.h * 0.078)};height:${px(el.h * 0.078)};border-radius:50%;background:rgba(255,255,255,.24);display:flex;align-items:center;justify-content:center;font-weight:800`, t, LETTERS[i]);
        mk('span', 'min-width:0;text-shadow:0 2px 8px rgba(0,0,0,.25)', t, a);
        if (animOK(el, opts) && !opts.again) enter(t, i + 1);
        return { t, badge };
      });
      if (animOK(el, opts) && !opts.again) enter(q, 0, 'translateY(-30px)');
      const tw = mk('div', `display:flex;align-items:center;gap:${px(el.h * 0.02)};width:86%;margin-top:${px(el.h * 0.045)};opacity:0;transition:opacity .3s`, box);
      const barWrap = mk('div', `flex:1;height:${px(el.h * 0.02)};border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden`, tw);
      const bar = mk('div', 'height:100%;width:100%;background:#fff;border-radius:99px;transform-origin:left', barWrap);
      const secLbl = mk('div', `flex:none;min-width:${px(el.h * 0.12)};text-align:right;font:800 ${px(el.h * 0.045)} ${FONT};font-variant-numeric:tabular-nums`, tw, '');
      let raf = 0;
      const show = (n, op) => {
        tiles.forEach(({ t, badge }, i) => {
          const right = i === +n.correct;
          t.style.opacity = n.revealed && !right ? '.25' : '1';
          t.style.filter = n.revealed && !right ? 'grayscale(.7)' : 'none';
          t.style.transform = n.revealed && right ? 'scale(1.05)' : 'none';
          t.style.boxShadow = n.revealed && right ? `0 0 0 ${px(el.h * 0.006)} #fff,0 0 ${px(el.h * 0.08)} ${alpha(QCOL[i], 0.8)},0 14px 40px rgba(0,0,0,.3)` : '';
          if (n.revealed && right) badge.innerHTML = svg(ICON.check, '0 0 24 24', 'width:60%;height:60%'); else badge.textContent = LETTERS[i];
        });
        cancelAnimationFrame(raf);
        if (n.timerStart && +n.seconds && isLive(opts) && !n.revealed) {
          tw.style.opacity = '1';
          let lastSec = -1, done = false;
          const loop = () => {
            if (!box.isConnected) return;
            const left = Math.max(0, n.seconds - (Date.now() - n.timerStart) / 1000);
            bar.style.transform = `scaleX(${(left / n.seconds).toFixed(4)})`;
            const s = Math.ceil(left);
            if (s !== lastSec) {
              lastSec = s; secLbl.textContent = s + 's';
              const urgent = s <= 5 && s > 0;
              bar.style.background = urgent ? '#ff5a5f' : left / n.seconds < 0.4 ? '#ffc04a' : '#fff';
              secLbl.style.color = urgent ? '#ff8a8d' : '#fff';
              if (urgent && op === 'timer') { G.sfx('tick', n); if (!reduced(n)) pop(secLbl, 1.25, 300); }
            }
            if (left <= 0) { if (!done) { done = true; secLbl.textContent = 'Time’s up!'; secLbl.style.minWidth = 'auto'; if (op === 'timer') G.sfx('buzz', n); } return; }
            raf = requestAnimationFrame(loop);
          };
          loop();
        } else { tw.style.opacity = '0'; secLbl.textContent = ''; }
      };
      show(el, null);
      return { update(n, op) { show(n, op); if (op === 'reveal') { const t = tiles[+n.correct]; if (t && !reduced(n)) pop(t.t, 1.1, 500); G.sfx('ding', n); } }, destroy() { cancelAnimationFrame(raf); } };
    }
  };

  // ---------------- Team maker ----------------
  const teams = {
    name: 'Team maker', icon: 'users', cat: 'Classroom', bg: '#0b1f3a', setupFirst: true, accent: ['#3d7bfd', '#1d8a4f', '#e0457b'],
    desc: 'Shuffle a class list into random teams and deal the names onto the screen like cards.',
    defaults: () => ({ title: 'Teams', names: ['Name 1', 'Name 2', 'Name 3', 'Name 4', 'Name 5', 'Name 6', 'Name 7', 'Name 8'], groups: 2, groupNames: [], result: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'names', label: 'Names (one per line)', type: 'list' }, { key: 'groups', label: 'Number of teams', type: 'number' }, { key: 'groupNames', label: 'Team names (optional, one per line)', type: 'list' }],
    controls: el => [{ buttons: [{ label: 'Make teams', op: 'make', primary: true, big: true }, { label: 'Clear', op: 'clear' }] }],
    apply(el, op) {
      if (op === 'clear') { el.result = null; return {}; }
      const n = clamp(+el.groups || 2, 2, 12);
      const out = Array.from({ length: n }, () => []);
      shuffle(el.names || []).forEach((nm, i) => out[i % n].push(nm));
      el.result = out; return {};
    },
    render(box, el, opts) {
      title(box, el);
      const n = clamp(+el.groups || 2, 2, 12);
      const row = mk('div', `display:flex;gap:${px(el.w * 0.015)};width:94%;justify-content:center;align-items:flex-start`, box);
      const cols = Array.from({ length: n }, (_, i) => {
        const col = COLORS[i % COLORS.length];
        const c = mk('div', `flex:1;min-width:0;max-width:${px(el.w * 0.3)};${glass(el.h * 0.028)};overflow:hidden`, row);
        mk('div', `background:linear-gradient(180deg,${shade(col, 0.08)},${shade(col, -0.2)});padding:${px(el.h * 0.017)};text-align:center;font:800 ${px(el.h * 0.042)} ${FONT};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 2px 8px rgba(0,0,0,.3)`, c, (el.groupNames || [])[i] || 'Team ' + (i + 1));
        return mk('div', `padding:${px(el.h * 0.016)};display:flex;flex-direction:column;gap:${px(el.h * 0.009)};min-height:${px(el.h * 0.1)}`, c);
      });
      const fs = Math.round(el.h * clamp(0.6 / Math.max(1, Math.ceil((el.names || []).length / n)), 0.026, 0.045));
      let timers = [];
      const fill = (res, animate, m) => {
        timers.forEach(clearTimeout); timers = [];
        cols.forEach(c => c.innerHTML = '');
        if (!res) return;
        let k = 0; const maxLen = Math.max(0, ...res.map(r => r.length));
        for (let r = 0; r < maxLen; r++) res.forEach((list, i) => {
          if (!list[r] || !cols[i]) return;
          const it = mk('div', `font:600 ${px(fs)} ${FONT};text-align:center;padding:${px(fs * 0.18)};border-radius:${px(fs * 0.3)};background:rgba(255,255,255,.08);white-space:nowrap;overflow:hidden;text-overflow:ellipsis`, cols[i], list[r]);
          if (animate) { const delay = k * 85; anim(it, [{ opacity: 0, transform: 'translate3d(0,-50px,0) rotate(-6deg) scale(.8)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay, fill: 'backwards', easing: 'cubic-bezier(.2,1.2,.4,1)' }); if (k < 40) timers.push(setTimeout(() => G.sfx('soft', m), delay)); }
          k++;
        });
      };
      fill(el.result, false, el);
      return { update(nw, op) { fill(nw.result, op === 'make' && !reduced(nw), nw); }, destroy() { timers.forEach(clearTimeout); } };
    }
  };

  // ---------------- Bingo caller ----------------
  const BINGO_COL = ['#3d7bfd', '#e0457b', '#1d8a4f', '#f5a623', '#9b5de5', '#20b2aa', '#c4322b', '#ff7a45', '#4fc3f7', '#8bc34a'];
  const bingoGroup = (n, max) => max === 75 ? Math.floor((n - 1) / 15) : Math.floor((n - 1) / 10);
  const bingo = {
    name: 'Bingo caller', icon: 'grid', cat: 'Games', bg: '#10203a', accent: ['#3d7bfd', '#e0457b', '#f5a623'],
    desc: 'Rolls in a numbered ball with a big reveal, shows the last few calls and keeps a board of everything called.',
    defaults: () => ({ title: 'Bingo', max: 75, called: [] }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'max', label: 'Numbers', type: 'select', options: [[75, '1–75'], [90, '1–90'], [100, '1–100']] }],
    controls: el => [{ buttons: [{ label: 'Call next', op: 'call', primary: true, big: true }, { label: 'Undo', op: 'undo' }, { label: 'New game', op: 'reset', confirm: 'Start a new game? The board is cleared.' }] }, { label: (el.called || []).length + ' of ' + el.max + ' called' + ((el.called || []).length ? ' · last ' + el.called[el.called.length - 1] : '') }],
    apply(el, op) {
      el.called = el.called || [];
      if (op === 'reset') el.called = [];
      if (op === 'undo') el.called.pop();
      if (op === 'call') { const pool = []; for (let i = 1; i <= +el.max; i++) if (!el.called.includes(i)) pool.push(i); if (!pool.length) return { empty: true }; el.called.push(pool[rnd(pool.length)]); }
      return {};
    },
    render(box, el, opts) {
      const max = +el.max || 75;
      box.style.flexDirection = 'row'; box.style.gap = px(el.w * 0.045);
      const left = mk('div', 'display:flex;flex-direction:column;align-items:center', box);
      title(left, el);
      const B = el.h * 0.42;
      const ball = mk('div', `position:relative;width:${px(B)};height:${px(B)};border-radius:50%;box-shadow:0 30px 80px rgba(0,0,0,.45)`, left);
      const inner = mk('div', `position:absolute;inset:18%;border-radius:50%;background:radial-gradient(circle at 38% 32%,#ffffff,#e9edf5 70%,#c9d0de);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#10151f;box-shadow:inset 0 -${px(B * 0.02)} ${px(B * 0.05)} rgba(0,0,0,.18)`, ball);
      const lt = mk('div', `font:800 ${px(B * 0.1)} ${FONT};letter-spacing:.1em;opacity:.65;line-height:1`, inner);
      const num = mk('div', `font:800 ${px(B * 0.3)} ${FONT};line-height:1.05;font-variant-numeric:tabular-nums`, inner);
      const shine = mk('div', `position:absolute;left:14%;top:8%;width:36%;height:22%;border-radius:50%;background:radial-gradient(ellipse,rgba(255,255,255,.55),rgba(255,255,255,0) 70%);transform:rotate(-30deg)`, ball);
      const trail = mk('div', `display:flex;gap:${px(el.h * 0.014)};margin-top:${px(el.h * 0.04)};min-height:${px(el.h * 0.08)}`, left);
      const cols = 10, board = mk('div', `display:grid;grid-template-columns:repeat(${cols},1fr);gap:${px(el.h * 0.007)};width:${px(el.w * 0.42)}`, box);
      const cells = [];
      for (let i = 1; i <= max; i++) cells[i] = mk('div', `aspect-ratio:1;border-radius:${px(el.h * 0.01)};display:flex;align-items:center;justify-content:center;font:700 ${px(el.h * (max > 75 ? 0.022 : 0.027))} ${FONT};background:rgba(255,255,255,.06);color:rgba(255,255,255,.32);transition:background .35s,color .35s,box-shadow .35s`, board, String(i));
      const paintBall = v => {
        if (!v) { ball.style.background = 'radial-gradient(circle at 35% 30%,#56607a,#2a3146)'; lt.textContent = ''; num.textContent = '—'; return; }
        const col = BINGO_COL[bingoGroup(v, max) % BINGO_COL.length];
        ball.style.background = `radial-gradient(circle at 35% 30%,${shade(col, 0.35)},${col} 55%,${shade(col, -0.35)})`;
        lt.textContent = max === 75 ? 'BINGO'[bingoGroup(v, 75)] : ''; num.textContent = v;
      };
      const paint = n => {
        const c = n.called || [];
        cells.forEach((cell, i) => { if (!cell) return; const on = c.includes(i), col = BINGO_COL[bingoGroup(i, max) % BINGO_COL.length], last = i === c[c.length - 1]; cell.style.background = on ? col : 'rgba(255,255,255,.06)'; cell.style.color = on ? '#fff' : 'rgba(255,255,255,.32)'; cell.style.boxShadow = last ? `0 0 0 ${px(el.h * 0.004)} #fff,0 0 ${px(el.h * 0.03)} ${col}` : 'none'; });
        paintBall(c[c.length - 1]);
        trail.innerHTML = '';
        c.slice(-6, -1).reverse().forEach((v, i) => { const col = BINGO_COL[bingoGroup(v, max) % BINGO_COL.length]; mk('div', `width:${px(el.h * 0.075)};height:${px(el.h * 0.075)};border-radius:50%;background:radial-gradient(circle at 35% 30%,${shade(col, 0.3)},${col} 60%,${shade(col, -0.3)});display:flex;align-items:center;justify-content:center;font:800 ${px(el.h * 0.03)} ${FONT};opacity:${1 - i * 0.15};box-shadow:0 8px 20px rgba(0,0,0,.3)`, trail, String(v)); });
      };
      paint(el);
      return {
        update(n, op, info) {
          if (info && info.empty) { num.textContent = '✓'; return; }
          paint(n);
          if (op === 'call' && !reduced(n)) {
            anim(ball, [{ transform: `translate3d(${px(-el.w * 0.25)},0,0) rotate(-540deg)`, opacity: 0 }, { transform: `translate3d(${px(el.w * 0.01)},0,0) rotate(12deg)`, opacity: 1, offset: 0.75 }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.2,.8,.3,1)' });
            const c = cells[n.called[n.called.length - 1]]; if (c) setTimeout(() => pop(c, 1.5, 500), 700);
            G.sfx('whoosh', n); setTimeout(() => G.sfx('pop', n), 700);
          }
        }
      };
    }
  };

  // ---------------- Noise meter ----------------
  const noise = {
    name: 'Noise meter', icon: 'mic', cat: 'Classroom', bg: '#140d26', accent: ['#1d8a4f', '#f5a623', '#e0457b'],
    desc: '“Who can cheer the loudest?” Uses the PC’s microphone to show how loud the room is, with a high-score marker.',
    defaults: () => ({ title: 'Make some noise!', sensitivity: 5, running: false, peak: 0 }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'sensitivity', label: 'Sensitivity (1–10)', type: 'number' }],
    controls: el => [{ buttons: [{ label: el.running ? 'Stop' : 'Start listening', op: el.running ? 'stop' : 'start', primary: !el.running, big: true }, { label: 'Reset high score', op: 'reset' }] }],
    apply(el, op) { if (op === 'start') el.running = true; if (op === 'stop') el.running = false; if (op === 'reset') el.peak = 0; return {}; },
    render(box, el, opts) {
      title(box, el, 0.09);
      const H = el.h * 0.17;
      const wrap = mk('div', `position:relative;width:80%;height:${px(H)};border-radius:99px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.4),inset 0 0 0 ${px(el.h * 0.004)} rgba(255,255,255,.18)`, box);
      mk('div', 'position:absolute;inset:0;background:linear-gradient(90deg,#1d8a4f,#7bc043 35%,#f5a623 65%,#e8473c)', wrap);
      for (let i = 1; i < 10; i++) mk('div', `position:absolute;top:22%;bottom:22%;left:${i * 10}%;width:${px(el.h * 0.003)};background:rgba(255,255,255,.25)`, wrap);
      const cover = mk('div', 'position:absolute;inset:0;background:#20193a;transform:translate3d(0,0,0)', wrap);
      const peakWrap = mk('div', 'position:absolute;inset:0', wrap);
      mk('div', `position:absolute;top:0;bottom:0;left:-3px;width:6px;background:#fff;box-shadow:0 0 14px #fff`, peakWrap);
      const num = mk('div', `margin-top:${px(el.h * 0.04)};font:800 ${px(el.h * 0.14)} ${FONT};font-variant-numeric:tabular-nums;line-height:1`, box, '0');
      const word = mk('div', `font:800 ${px(el.h * 0.045)} ${FONT};letter-spacing:.12em;text-transform:uppercase;opacity:.85;min-height:1.3em;margin-top:${px(el.h * 0.012)}`, box, '');
      const best = mk('div', `font:600 ${px(el.h * 0.04)} ${FONT};opacity:.75;min-height:1.3em`, box, el.peak ? 'High score ' + el.peak : '');
      let state = Object.assign({}, el), stream = null, raf = 0, ctx = null, lastV = -1;
      const setPeak = v => { peakWrap.style.transform = `translate3d(${v}%,0,0)`; peakWrap.style.opacity = v ? '1' : '0'; };
      const WORDS = [[85, 'Incredible!'], [70, 'Loud!'], [45, 'Getting there'], [20, 'Warming up'], [0, '']];
      const stop = () => { cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (ctx) ctx.close().catch(() => {}); ctx = null; };
      const start = async () => {
        if (!isLive(opts) || stream) return;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
          ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
          const buf = new Float32Array(an.fftSize); let smooth = 0;
          const loop = () => {
            if (!box.isConnected) return stop();
            an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
            const rms = Math.sqrt(s / buf.length), sens = clamp(+state.sensitivity || 5, 1, 10);
            const level = clamp((20 * Math.log10(rms + 1e-6) + 60) * (0.9 + sens * 0.12), 0, 100);
            smooth += (level - smooth) * (level > smooth ? 0.35 : 0.12);
            cover.style.transform = `translate3d(${smooth.toFixed(2)}%,0,0)`;
            const v = Math.round(smooth);
            if (v !== lastV) { lastV = v; num.textContent = v; word.textContent = WORDS.find(w => v >= w[0])[1]; }
            if (v > (state.peak || 0)) { state.peak = v; setPeak(v); best.textContent = 'High score ' + v; }
            raf = requestAnimationFrame(loop);
          };
          loop();
        } catch (e) { num.textContent = 'No microphone'; num.style.fontSize = px(el.h * 0.06); }
      };
      setPeak(state.peak || 0);
      if (el.running) start();
      return {
        update(n, op) {
          state.sensitivity = n.sensitivity;
          if (op === 'reset') { state.peak = 0; best.textContent = ''; setPeak(0); }
          if (op === 'start') start();
          if (op === 'stop') { stop(); cover.style.transition = 'transform .6s ease-out'; cover.style.transform = 'translate3d(0,0,0)'; num.textContent = '0'; word.textContent = ''; setTimeout(() => cover.style.transition = '', 700); if (state.peak) { best.textContent = 'High score ' + state.peak; pop(best, 1.3); G.sfx('ding', n); } }
        },
        destroy: stop
      };
    }
  };

  // ---------------- Word scramble ----------------
  const scramble = {
    name: 'Word scramble', icon: 'text', cat: 'Games', bg: '#0e2a3a', setupFirst: true, accent: ['#20b2aa', '#3d7bfd', '#f5a623'],
    desc: 'The letters of a word, all mixed up. Reveal it with a smooth unscramble, then move to the next word.',
    defaults: () => ({ title: 'Unscramble the word', words: ['PRESENTATION', 'ASSEMBLY', 'MICROPHONE'], index: 0, order: null, revealed: false, hint: true }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'words', label: 'Words (one per line — add a hint after a | like “ELEPHANT | big grey animal”)', type: 'list' }, { key: 'hint', label: 'Show the hint', type: 'check' }],
    onEdit: el => { el.index = 0; el.order = null; el.revealed = false; },
    controls: el => [{ buttons: [{ label: el.revealed ? 'Next word' : 'Reveal', op: el.revealed ? 'next' : 'reveal', primary: true, big: true }, { label: 'Mix again', op: 'mix' }, { label: '‹ Back', op: 'prev' }, { label: 'Skip ›', op: 'next' }] }, { label: 'Word ' + ((+el.index || 0) + 1) + ' of ' + (el.words || []).length }],
    apply(el, op) {
      const words = el.words || []; if (!words.length) return {};
      const word = () => splitPair(words[(+el.index || 0) % words.length])[0].toUpperCase();
      const mix = () => { const n = word().length; let o; let tries = 0; do { o = shuffle([...Array(n).keys()]); } while (n > 1 && o.every((v, i) => v === i) && tries++ < 10); el.order = o; };
      if (op === 'next') { el.index = ((+el.index || 0) + 1) % words.length; el.revealed = false; mix(); }
      if (op === 'prev') { el.index = ((+el.index || 0) - 1 + words.length) % words.length; el.revealed = false; mix(); }
      if (op === 'mix') { el.revealed = false; mix(); }
      if (op === 'reveal') el.revealed = true;
      if (!el.order || el.order.length !== word().length) mix();
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const words = el.words || [];
      const [w, hint] = splitPair(words[(+el.index || 0) % Math.max(1, words.length)] || '');
      const word = (w || '').toUpperCase();
      const order = el.order && el.order.length === word.length ? el.order : [...Array(word.length).keys()];
      const gap = el.w * 0.01, size = Math.min(el.h * 0.16, el.w * 0.86 / Math.max(1, word.length) - gap), step = size + gap;
      const row = mk('div', `position:relative;height:${px(size * 1.15)};width:${px(step * word.length - gap)}`, box);
      const tiles = [...word].map(ch => {
        const t = mk('div', `position:absolute;left:0;top:0;width:${px(size)};height:${px(size)};border-radius:${px(size * 0.18)};background:linear-gradient(180deg,#ffffff,#e4e8f0);color:#141a2a;display:flex;align-items:center;justify-content:center;font:800 ${px(size * 0.6)} ${FONT};box-shadow:0 ${px(size * 0.08)} ${px(size * 0.2)} rgba(0,0,0,.4),inset 0 -${px(size * 0.05)} 0 rgba(0,0,0,.12);transition:transform .8s cubic-bezier(.3,1.25,.4,1),background .4s,color .4s`, row, ch === ' ' ? '' : ch);
        if (ch === ' ') t.style.visibility = 'hidden';
        return t;
      });
      const place = (revealed, stagger) => tiles.forEach((t, i) => {
        const pos = revealed ? i : order.indexOf(i);
        t.style.transitionDelay = stagger ? (i * 0.06) + 's' : '0s';
        t.style.transform = `translate3d(${(pos * step).toFixed(1)}px,0,0)`;
        t.style.background = revealed ? 'linear-gradient(180deg,#ffe28a,#f5b931)' : '';
        t.style.color = revealed ? '#4a3100' : '';
      });
      if (reduced(el)) tiles.forEach(t => t.style.transition = 'none');
      place(!!el.revealed, false);
      if (animOK(el, opts)) tiles.forEach((t, i) => anim(t, [{ opacity: 0, translate: '0 -60px', scale: '.6' }, { opacity: 1, translate: '0 0', scale: '1' }], { duration: 450, delay: i * 55, fill: 'backwards', easing: 'cubic-bezier(.2,1.3,.4,1)' }));
      if (hint && el.hint !== false) mk('div', `margin-top:${px(el.h * 0.06)};font:600 ${px(el.h * 0.045)} ${FONT};opacity:.8;padding:${px(el.h * 0.015)} ${px(el.h * 0.04)};border-radius:99px;background:rgba(255,255,255,.08)`, box, 'Hint: ' + hint);
      return { update(n, op) { if (op === 'reveal') { place(true, !reduced(n)); G.sfx('win', n); setTimeout(() => cheer(n, opts), 600); return; } return 'rerender'; } };
    }
  };

  // ---------------- Countdown ring ----------------
  const cdTotal = el => Math.max(1, (+el.minutes || 0) * 60 + (+el.seconds || 0)) * 1000;
  const cdLeft = el => { const base = el.left !== null && el.left !== undefined ? el.left : cdTotal(el); return el.running && el.startedAt ? base - (Date.now() - el.startedAt) : base; };
  const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  const countdown = {
    name: 'Countdown ring', icon: 'stopwatch', cat: 'Classroom', bg: '#0d1b2a', accent: ['#20b2aa', '#3d7bfd', '#9b5de5'],
    desc: 'A big countdown with a ring that empties and changes colour as time runs out — pack-up time, timed tasks, brain breaks. Start, pause and add a minute live.',
    defaults: () => ({ title: '', minutes: 5, seconds: 0, endText: 'Time’s up!', running: false, startedAt: null, left: null, total: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'minutes', label: 'Minutes', type: 'number' }, { key: 'seconds', label: 'Seconds', type: 'number' }, { key: 'endText', label: 'Text when finished', type: 'text' }, { key: 'sound', label: 'Alarm when finished', type: 'check', def: true }],
    onEdit: el => { el.running = false; el.startedAt = null; el.left = null; el.total = null; },
    controls: el => [{ buttons: [{ label: el.running ? 'Pause' : (el.left !== null && el.left !== undefined && el.left > 0 && el.left < cdTotal(el) ? 'Resume' : 'Start'), op: el.running ? 'pause' : 'start', primary: true, big: true }, { label: 'Reset', op: 'reset' }] }, { label: 'Time', buttons: [{ label: '−1 min', op: 'add', args: { ms: -60000 } }, { label: '−10 s', op: 'add', args: { ms: -10000 } }, { label: '+10 s', op: 'add', args: { ms: 10000 } }, { label: '+1 min', op: 'add', args: { ms: 60000 }, primary: true }] }],
    apply(el, op, a) {
      const rem = cdLeft(el);
      if (op === 'start' && !el.running) { el.left = rem <= 0 ? cdTotal(el) : rem; if (rem <= 0) el.total = null; el.startedAt = Date.now(); el.running = true; }
      if (op === 'pause' && el.running) { el.left = Math.max(0, rem); el.running = false; el.startedAt = null; }
      if (op === 'add') { const nl = Math.max(0, Math.max(0, rem) + ((a && a.ms) || 60000)); el.total = Math.max(el.total || cdTotal(el), nl); el.left = nl; if (el.running) el.startedAt = Date.now(); }
      if (op === 'reset') { el.running = false; el.startedAt = null; el.left = null; el.total = null; }
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const S = el.h * (el.title ? 0.62 : 0.72), R = 44, C = 2 * Math.PI * R;
      const wrap = mk('div', `position:relative;width:${px(S)};height:${px(S)}`, box);
      wrap.innerHTML = `<svg viewBox="0 0 100 100" width="100%" height="100%" style="display:block;transform:rotate(-90deg);overflow:visible"><circle cx="50" cy="50" r="${R}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="7"/><circle class="ring" cx="50" cy="50" r="${R}" fill="none" stroke="#20d39a" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="0" style="filter:drop-shadow(0 0 2.5px currentColor)"/></svg>`;
      const ring = wrap.querySelector('.ring');
      const mid = mk('div', 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center', wrap);
      const time = mk('div', `font:800 ${px(S * 0.24)} ${FONT};font-variant-numeric:tabular-nums;line-height:1;letter-spacing:-.01em`, mid);
      const sub = mk('div', `font:700 ${px(S * 0.055)} ${FONT};letter-spacing:.18em;text-transform:uppercase;opacity:.6;margin-top:${px(S * 0.03)}`, mid);
      let state = el, raf = 0, rang = cdLeft(el) <= 0, lastTxt = '', lastSec = -1;
      const colorFor = f => f > 0.5 ? '#20d39a' : f > 0.2 ? '#ffc04a' : '#ff5a5f';
      const draw = () => {
        const tot = state.total || cdTotal(state), left = cdLeft(state), f = clamp(left / tot, 0, 1);
        ring.setAttribute('stroke-dashoffset', (C * (1 - f)).toFixed(2));
        const col = colorFor(f); ring.setAttribute('stroke', col); ring.style.color = col;
        const txt = left <= 0 ? (state.endText || '0:00') : fmt(left);
        if (txt !== lastTxt) { lastTxt = txt; time.textContent = txt; time.style.fontSize = px(S * (left <= 0 && txt.length > 5 ? Math.min(0.24, 1.25 / txt.length) : 0.24)); }
        sub.textContent = left <= 0 ? '' : state.running ? 'remaining' : (state.left !== null && state.left !== undefined && left < tot ? 'paused' : 'ready');
        const s = Math.ceil(left / 1000);
        if (state.running && isLive(opts) && s !== lastSec) { lastSec = s; if (s <= 10 && s > 0) { G.sfx('soft', state); if (!reduced(state)) pop(time, 1.06, 300); } }
        if (left <= 0 && state.running && isLive(opts) && !rang) { rang = true; if (state.sound !== false) G.sfx('alarm', state); if (!reduced(state)) { pop(wrap, 1.08, 600); anim(ring, [{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 700, iterations: 3 }); } }
        if (left > 0) rang = false;
        if (state.running && left > 0 && isLive(opts) && box.isConnected) raf = requestAnimationFrame(draw);
      };
      draw();
      if (animOK(el, opts) && !opts.again) enter(wrap, 0, 'scale(.85)');
      return { update(n) { state = n; cancelAnimationFrame(raf); draw(); }, destroy() { cancelAnimationFrame(raf); } };
    }
  };

  // ---------------- Traffic light ----------------
  const LAMP = { red: '#ff3b3b', amber: '#ffb020', green: '#22d36a' };
  const traffic = {
    name: 'Traffic light', icon: 'traffic', cat: 'Classroom', bg: '#111827', accent: ['#3d5afe', '#5b6b8c', '#2a3a6b'],
    desc: 'Red, amber and green for noise levels or “stop / get ready / go”. Change the light live; rename what each one means.',
    defaults: () => ({ title: '', state: 'green', red: 'Silent', amber: 'Whisper voices', green: 'Talking is fine' }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'red', label: 'Red means', type: 'text' }, { key: 'amber', label: 'Amber means', type: 'text' }, { key: 'green', label: 'Green means', type: 'text' }],
    controls: el => [{ buttons: ['red', 'amber', 'green'].map(s => ({ label: s[0].toUpperCase() + s.slice(1), op: 'set', args: { s }, primary: el.state === s, big: true })) }],
    apply(el, op, a) { if (op === 'set') el.state = a.s; return {}; },
    render(box, el, opts) {
      title(box, el);
      const row = mk('div', `display:flex;align-items:center;gap:${px(el.w * 0.05)};margin-left:${px(el.w * 0.06)}`, box);
      const L = el.h * (el.title ? 0.19 : 0.21);
      const house = mk('div', `display:flex;flex-direction:column;gap:${px(L * 0.18)};padding:${px(L * 0.22)};border-radius:${px(L * 0.45)};background:linear-gradient(180deg,#2a3142,#141924);box-shadow:0 30px 80px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.12),inset 0 0 0 ${px(L * 0.03)} rgba(0,0,0,.4)`, row);
      const lamps = {};
      for (const s of ['red', 'amber', 'green']) {
        const l = mk('div', `position:relative;width:${px(L)};height:${px(L)};border-radius:50%;background:radial-gradient(circle at 40% 35%,${shade(LAMP[s], -0.55)},${shade(LAMP[s], -0.78)});box-shadow:inset 0 ${px(L * 0.04)} ${px(L * 0.1)} rgba(0,0,0,.6)`, house);
        const glow = mk('div', 'position:absolute;inset:0;opacity:0;transition:opacity .35s ease', l);
        mk('div', `position:absolute;left:-110%;top:-110%;width:320%;height:320%;border-radius:50%;background:radial-gradient(circle,${alpha(LAMP[s], 0.55)} 0%,${alpha(LAMP[s], 0.22)} 22%,${alpha(LAMP[s], 0)} 50%);pointer-events:none`, glow);
        mk('div', `position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 40% 35%,#fff 0%,${LAMP[s]} 35%,${shade(LAMP[s], -0.25)} 100%)`, glow);
        lamps[s] = glow;
      }
      const cap = mk('div', `flex:none;width:${px(el.w * 0.46)};text-align:left;font:800 ${px(el.h * 0.11)} ${FONT};line-height:1.1;text-shadow:0 8px 30px rgba(0,0,0,.4);overflow-wrap:break-word`, row);
      const paint = (n, animate) => {
        for (const s in lamps) lamps[s].style.opacity = n.state === s ? '1' : '0';
        cap.textContent = n[n.state] || ''; cap.style.color = shade(LAMP[n.state] || '#fff', 0.55);
        if (animate) { anim(cap, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'ease-out' }); G.sfx('soft', n); }
      };
      paint(el, false);
      return { update(n) { paint(n, !reduced(n)); } };
    }
  };

  // ---------------- Word guess (friendly hangman with hearts) ----------------
  const wgWord = el => { const w = (el.words || [])[(+el.index || 0) % Math.max(1, (el.words || []).length)] || ''; const [word, hint] = splitPair(w); return { word: (word || '').toUpperCase(), hint }; };
  const wgState = el => { const { word } = wgWord(el), g = el.guessed || []; const letters = [...new Set(word.replace(/[^A-Z]/g, ''))]; const wrong = g.filter(l => !word.includes(l)); const lives = Math.max(1, +el.lives || 7); return { word, wrong, left: lives - wrong.length, lives, solved: letters.length > 0 && letters.every(l => g.includes(l)), lost: wrong.length >= lives }; };
  const wordguess = {
    name: 'Word guess', icon: 'type', cat: 'Games', bg: '#1a1033', setupFirst: true, accent: ['#9b5de5', '#e0457b', '#3d7bfd'],
    desc: 'Guess the hidden word one letter at a time before the hearts run out (a friendly hangman). Tap letters on the control screen.',
    defaults: () => ({ title: 'Guess the word', words: ['ASSEMBLY | Everyone together in the hall', 'LIBRARY | Full of books', 'SCIENCE | Experiments and labs'], lives: 7, index: 0, guessed: [], shown: false, hint: true }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'words', label: 'Words (one per line — add a hint after a |)', type: 'list' }, { key: 'lives', label: 'Hearts (wrong guesses allowed)', type: 'number' }, { key: 'hint', label: 'Show the hint', type: 'check' }],
    onEdit: el => { el.index = 0; el.guessed = []; el.shown = false; },
    controls: el => { const s = wgState(el), over = s.solved || s.lost || el.shown; return [
      { compact: true, buttons: ALPHA.map(l => ({ label: l, op: 'guess', args: { l }, disabled: over || (el.guessed || []).includes(l) })) },
      { buttons: [{ label: 'Show word', op: 'show' }, { label: '‹ Back', op: 'prev' }, { label: 'Next word', op: 'next', primary: over }] },
      { label: 'Word ' + ((+el.index || 0) + 1) + ' of ' + (el.words || []).length + ' · ' + (s.solved ? 'solved!' : s.lost ? 'out of hearts' : s.left + ' hearts left') }]; },
    apply(el, op, a) {
      el.guessed = el.guessed || [];
      if (op === 'guess' && !el.guessed.includes(a.l)) { el.guessed.push(a.l); const s = wgState(el); return { l: a.l, hit: s.word.includes(a.l), solved: s.solved, lost: s.lost }; }
      if (op === 'show') el.shown = true;
      if (op === 'next') { el.index = ((+el.index || 0) + 1) % Math.max(1, (el.words || []).length); el.guessed = []; el.shown = false; }
      if (op === 'prev') { const n = Math.max(1, (el.words || []).length); el.index = ((+el.index || 0) - 1 + n) % n; el.guessed = []; el.shown = false; }
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const { word, hint } = wgWord(el);
      const st0 = wgState(el);
      const hearts = mk('div', `display:flex;gap:${px(el.h * 0.012)};margin-bottom:${px(el.h * 0.05)}`, box);
      const H = Math.min(el.h * 0.08, el.w * 0.6 / st0.lives);
      const hs = Array.from({ length: st0.lives }, () => { const d = mk('div', `width:${px(H)};height:${px(H)};transition:opacity .4s,transform .5s cubic-bezier(.3,1.4,.4,1),filter .4s`, hearts); d.innerHTML = svg(ICON.heart); return d; });
      const n = word.length, gap = el.w * 0.008;
      const size = Math.min(el.h * 0.13, el.w * 0.88 / Math.max(1, n) - gap);
      const slots = mk('div', `display:flex;gap:${px(gap)};justify-content:center;flex-wrap:nowrap`, box);
      const tiles = [...word].map(ch => {
        if (!/[A-Z]/.test(ch)) return { ch, t: mk('div', `width:${px(ch === ' ' ? size * 0.5 : size)};height:${px(size * 1.15)};display:flex;align-items:center;justify-content:center;font:800 ${px(size * 0.6)} ${FONT}`, slots, ch === ' ' ? '' : ch), fixed: true };
        const t = mk('div', `position:relative;width:${px(size)};height:${px(size * 1.15)};perspective:${px(size * 4)}`, slots);
        const card = mk('div', `position:absolute;inset:0;border-radius:${px(size * 0.14)};background:rgba(255,255,255,.08);border-bottom:${px(size * 0.06)} solid rgba(255,255,255,.55);display:flex;align-items:center;justify-content:center;font:800 ${px(size * 0.62)} ${FONT};transition:background .35s,color .35s`, t);
        return { ch, t, card };
      });
      const wrongRow = mk('div', `margin-top:${px(el.h * 0.05)};font:700 ${px(el.h * 0.042)} ${FONT};letter-spacing:.25em;opacity:.7;min-height:1.3em`, box);
      const hintEl = hint && el.hint !== false ? mk('div', `margin-top:${px(el.h * 0.02)};font:600 ${px(el.h * 0.04)} ${FONT};opacity:.8;padding:${px(el.h * 0.012)} ${px(el.h * 0.035)};border-radius:99px;background:rgba(255,255,255,.08)`, box, 'Hint: ' + hint) : null;
      const paint = (m, info) => {
        const s = wgState(m), g = m.guessed || [], showAll = m.shown || s.lost;
        hs.forEach((h, i) => { const alive = i < s.left; h.style.opacity = alive ? '1' : '.18'; h.style.filter = alive ? 'none' : 'grayscale(1)'; h.style.transform = alive ? 'none' : 'scale(.75)'; });
        tiles.forEach(t => {
          if (t.fixed) return;
          const known = g.includes(t.ch);
          const vis = known || showAll;
          const fresh = info && info.l === t.ch && info.hit;
          if (vis && !t.card.textContent) {
            t.card.textContent = t.ch;
            if (animOK(m, opts) && (fresh || info)) anim(t.card, [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0)' }], { duration: 450, easing: 'cubic-bezier(.3,1.4,.4,1)' });
          }
          if (!vis) t.card.textContent = '';
          t.card.style.background = s.solved ? 'linear-gradient(180deg,#ffe28a,#f5b931)' : (!known && showAll) ? 'rgba(255,90,95,.35)' : 'rgba(255,255,255,.08)';
          t.card.style.color = s.solved ? '#4a3100' : '#fff';
        });
        wrongRow.textContent = s.wrong.length ? 'Not in it: ' + s.wrong.join(' ') : '';
        return s;
      };
      paint(el, null);
      if (animOK(el, opts) && !opts.again) tiles.forEach((t, i) => enter(t.t, i * 0.6, 'translateY(30px)'));
      return {
        update(m, op, info) {
          if (op === 'next') return 'rerender';
          const s = paint(m, op === 'guess' ? info : { show: true });
          if (op === 'guess' && info) {
            if (info.hit) G.sfx('ding', m); else { G.sfx('buzz', m); const h = hs[s.left]; if (h && !reduced(m)) anim(h, [{ transform: 'scale(1)' }, { transform: 'scale(1.4) rotate(-12deg)' }, { transform: 'scale(.75)' }], { duration: 500 }); if (!reduced(m)) shake(slots); }
            if (info.solved) { setTimeout(() => { G.sfx('win', m); cheer(m, opts); }, 350); }
          }
        }
      };
    }
  };

  // ---------------- Noughts & crosses ----------------
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const XCOL = '#ff5a8a', OCOL = '#4da3ff';
  const ttt = {
    name: 'Noughts & crosses', icon: 'ttt', cat: 'Games', bg: '#0f1a30', accent: [XCOL, OCOL, '#9b5de5'],
    desc: 'Two teams play noughts & crosses on the big screen. Tap squares on the control screen; it draws the marks and the winning line, and keeps score.',
    defaults: () => ({ title: '', xName: 'Team X', oName: 'Team O', board: Array(9).fill(''), turn: 'X', starts: 'X', winner: null, line: null, xWins: 0, oWins: 0, draws: 0 }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'xName', label: 'X team name', type: 'text' }, { key: 'oName', label: 'O team name', type: 'text' }],
    controls: el => [
      ...[0, 1, 2].map(r => ({ compact: true, grid3: true, buttons: [0, 1, 2].map(c => { const i = r * 3 + c, v = el.board[i]; return { label: v || '·', op: 'move', args: { i }, disabled: !!v || !!el.winner }; }) })),
      { label: el.winner ? (el.winner === 'draw' ? 'Draw' : (el.winner === 'X' ? el.xName : el.oName) + ' wins!') : 'Turn: ' + (el.turn === 'X' ? el.xName + ' (X)' : el.oName + ' (O)') },
      { buttons: [{ label: 'New game', op: 'new', primary: !!el.winner }, { label: 'Undo', op: 'undo' }, { label: 'Reset scores', op: 'scores', confirm: 'Reset the scores?' }] }],
    apply(el, op, a) {
      el.board = el.board || Array(9).fill(''); el.hist = el.hist || [];
      if (op === 'move' && !el.board[a.i] && !el.winner) {
        el.board[a.i] = el.turn; el.hist.push(a.i);
        const ln = LINES.find(L => L.every(i => el.board[i] === el.turn));
        if (ln) { el.winner = el.turn; el.line = ln; if (el.turn === 'X') el.xWins++; else el.oWins++; }
        else if (el.board.every(Boolean)) { el.winner = 'draw'; el.draws++; }
        else el.turn = el.turn === 'X' ? 'O' : 'X';
        return { i: a.i };
      }
      if (op === 'undo' && el.hist.length) {
        if (el.winner) { if (el.winner === 'X') el.xWins--; else if (el.winner === 'O') el.oWins--; else el.draws--; }
        const i = el.hist.pop(); el.turn = el.board[i]; el.board[i] = ''; el.winner = null; el.line = null;
      }
      if (op === 'new') { el.starts = el.starts === 'X' ? 'O' : 'X'; el.turn = el.starts; el.board = Array(9).fill(''); el.winner = null; el.line = null; el.hist = []; }
      if (op === 'scores') { el.xWins = 0; el.oWins = 0; el.draws = 0; }
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const row = mk('div', `display:flex;align-items:center;gap:${px(el.w * 0.05)}`, box);
      const G3 = el.h * (el.title ? 0.66 : 0.76), cell = G3 / 3;
      const side = (name, sym, col) => {
        const c = mk('div', `width:${px(el.w * 0.17)};padding:${px(el.h * 0.03)};text-align:center;${glass(el.h * 0.03)};transition:transform .5s cubic-bezier(.2,1.3,.4,1),box-shadow .5s`, row);
        const ic = mk('div', `width:${px(el.h * 0.1)};height:${px(el.h * 0.1)};margin:0 auto ${px(el.h * 0.015)}`, c);
        ic.innerHTML = sym === 'X' ? svg(`<path d="M6 6l12 12M18 6L6 18" stroke="${col}" stroke-width="3.4" stroke-linecap="round"/>`) : svg(`<circle cx="12" cy="12" r="7" fill="none" stroke="${col}" stroke-width="3.4"/>`);
        mk('div', `font:800 ${px(el.h * 0.04)} ${FONT};white-space:nowrap;overflow:hidden;text-overflow:ellipsis`, c, name);
        const sc = mk('div', `font:800 ${px(el.h * 0.11)} ${FONT};font-variant-numeric:tabular-nums;line-height:1.1`, c);
        return { c, sc };
      };
      const X = side(el.xName || 'X', 'X', XCOL);
      const gridW = mk('div', `position:relative;width:${px(G3)};height:${px(G3)}`, row);
      const O = side(el.oName || 'O', 'O', OCOL);
      row.appendChild(O.c);
      const lw = G3 * 0.022;
      for (let k = 1; k < 3; k++) { mk('div', `position:absolute;left:${px(cell * k - lw / 2)};top:0;width:${px(lw)};height:100%;border-radius:99px;background:rgba(255,255,255,.85)`, gridW); mk('div', `position:absolute;top:${px(cell * k - lw / 2)};left:0;height:${px(lw)};width:100%;border-radius:99px;background:rgba(255,255,255,.85)`, gridW); }
      const marks = Array.from({ length: 9 }, (_, i) => mk('div', `position:absolute;left:${px((i % 3) * cell + cell * 0.16)};top:${px(Math.floor(i / 3) * cell + cell * 0.16)};width:${px(cell * 0.68)};height:${px(cell * 0.68)}`, gridW));
      const drawMark = (i, v, animate) => {
        const L = 34;
        marks[i].innerHTML = v === 'X'
          ? svg(`<path d="M5 5L19 19" stroke="${XCOL}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="${L}" stroke-dashoffset="${animate ? L : 0}" style="filter:drop-shadow(0 0 1.5px ${XCOL})"></path><path d="M19 5L5 19" stroke="${XCOL}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="${L}" stroke-dashoffset="${animate ? L : 0}" style="filter:drop-shadow(0 0 1.5px ${XCOL})"/>`)
          : v === 'O' ? svg(`<circle cx="12" cy="12" r="8" fill="none" stroke="${OCOL}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="51" stroke-dashoffset="${animate ? 51 : 0}" transform="rotate(-90 12 12)" style="filter:drop-shadow(0 0 1.5px ${OCOL})"/>`) : '';
        if (animate) {
          const paths = marks[i].querySelectorAll('path,circle');
          paths.forEach((p, k) => anim(p, [{ strokeDashoffset: p.getAttribute('stroke-dashoffset') }, { strokeDashoffset: '0' }], { duration: 260, delay: k * 200, fill: 'forwards', easing: 'ease-out' }));
        }
      };
      const lineSvg = mk('div', 'position:absolute;inset:0;pointer-events:none', gridW);
      const drawLine = (ln, col, animate) => {
        if (!ln) { lineSvg.innerHTML = ''; return; }
        const c = i => [((i % 3) + 0.5) * 100 / 3, (Math.floor(i / 3) + 0.5) * 100 / 3];
        const [x1, y1] = c(ln[0]), [x2, y2] = c(ln[2]);
        const ex = (x2 - x1) * 0.18, ey = (y2 - y1) * 0.18, len = Math.hypot(x2 - x1 + 2 * ex, y2 - y1 + 2 * ey);
        lineSvg.innerHTML = svg(`<line x1="${x1 - ex}" y1="${y1 - ey}" x2="${x2 + ex}" y2="${y2 + ey}" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray="${len}" stroke-dashoffset="${animate ? len : 0}" style="filter:drop-shadow(0 0 2px ${col})"/>`, '0 0 100 100');
        if (animate) anim(lineSvg.querySelector('line'), [{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 450, fill: 'forwards', easing: 'ease-out' });
      };
      const paint = (m, info) => {
        m.board.forEach((v, i) => { if (!info || info.i !== i) drawMark(i, v, false); });
        if (info && info.i !== undefined) drawMark(info.i, m.board[info.i], animOK(m, opts));
        X.sc.textContent = m.xWins || 0; O.sc.textContent = m.oWins || 0;
        const glow = (s, on, col) => { s.c.style.transform = on ? `translateY(${px(-el.h * 0.02)}) scale(1.04)` : 'none'; s.c.style.boxShadow = on ? `0 30px 80px rgba(0,0,0,.35),0 0 0 ${px(el.h * 0.005)} ${col},0 0 ${px(el.h * 0.06)} ${alpha(col, 0.5)}` : ''; };
        glow(X, m.winner ? m.winner === 'X' : m.turn === 'X', XCOL); glow(O, m.winner ? m.winner === 'O' : m.turn === 'O', OCOL);
        drawLine(m.line, m.winner === 'X' ? XCOL : OCOL, !!(info && info.i !== undefined && m.winner && m.winner !== 'draw' && animOK(m, opts)));
      };
      paint(el, null);
      return {
        update(m, op, info) {
          if (op === 'new' || op === 'undo') return 'rerender';
          paint(m, op === 'move' ? info : null);
          if (op === 'move') { G.sfx('pop', m); if (m.winner && m.winner !== 'draw') setTimeout(() => { G.sfx('win', m); cheer(m, opts); }, 500); else if (m.winner === 'draw') setTimeout(() => G.sfx('soft', m), 300); }
        }
      };
    }
  };

  // ---------------- Higher or lower ----------------
  const SUITS = ['♠', '♥', '♦', '♣'].map(s => s + '︎');
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const hilo = {
    name: 'Higher or lower', icon: 'cards', cat: 'Games', bg: '#0d3b2e', accent: ['#1d8a4f', '#f5a623', '#e0457b'],
    desc: 'Will the next card be higher or lower? Big playing cards flip over, with a streak counter and best score.',
    defaults: () => ({ title: 'Higher or lower?', deck: null, pos: 0, streak: 0, best: 0, last: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }],
    controls: el => [{ buttons: [{ label: 'Higher', op: 'hi', primary: true, big: true }, { label: 'Lower', op: 'lo', primary: true, big: true }] }, { label: 'Streak ' + (el.streak || 0) + ' · best ' + (el.best || 0) }, { buttons: [{ label: 'New deck', op: 'new' }] }],
    apply(el, op) {
      if (!el.deck || op === 'new') { el.deck = shuffle([...Array(52).keys()]); el.pos = 0; el.streak = 0; el.last = null; if (op === 'new') return {}; }
      if (op === 'hi' || op === 'lo') {
        if (el.pos + 1 >= el.deck.length) { const cur = el.deck[el.pos]; el.deck = [cur, ...shuffle([...Array(52).keys()].filter(x => x !== cur))]; el.pos = 0; }
        const a = el.deck[el.pos] % 13, b = el.deck[el.pos + 1] % 13;
        const res = a === b ? 'same' : ((op === 'hi') === (b > a)) ? 'right' : 'wrong';
        el.streak = res === 'right' ? (el.streak || 0) + 1 : res === 'same' ? (el.streak || 0) : 0;
        el.best = Math.max(el.best || 0, el.streak); el.pos++; el.last = { guess: op, res };
      }
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const deck = el.deck || [0, 51];
      const CW = el.h * 0.36, CH = CW * 1.4;
      const row = mk('div', `display:flex;align-items:center;gap:${px(el.w * 0.06)};margin-top:${px(el.h * 0.015)}`, box);
      const face = (id, parent) => {
        const red = [1, 2].includes(Math.floor(id / 13)), col = red ? '#d62839' : '#151b2b', r = RANKS[id % 13], s = SUITS[Math.floor(id / 13)];
        const f = mk('div', `position:absolute;inset:0;border-radius:${px(CW * 0.08)};background:linear-gradient(160deg,#ffffff,#f1f2f6);color:${col};box-shadow:0 20px 50px rgba(0,0,0,.45),inset 0 0 0 1px rgba(0,0,0,.08);backface-visibility:hidden;font-family:Georgia,'Times New Roman',serif`, parent);
        const corner = (rot) => { const c = mk('div', `position:absolute;${rot ? 'right' : 'left'}:${px(CW * 0.07)};${rot ? 'bottom' : 'top'}:${px(CW * 0.05)};text-align:center;line-height:1;font-weight:700;${rot ? 'transform:rotate(180deg)' : ''}`, f); mk('div', `font-size:${px(CW * 0.17)}`, c, r); mk('div', `font-size:${px(CW * 0.14)}`, c, s); };
        corner(false); corner(true);
        mk('div', `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:${px(CW * 0.55)}`, f, s);
        return f;
      };
      const back = parent => { const b = mk('div', `position:absolute;inset:0;border-radius:${px(CW * 0.08)};background:repeating-linear-gradient(45deg,#1f4fa8 0 ${px(CW * 0.04)},#2a62c9 ${px(CW * 0.04)} ${px(CW * 0.08)});box-shadow:0 20px 50px rgba(0,0,0,.45),inset 0 0 0 ${px(CW * 0.05)} #fff;backface-visibility:hidden;transform:rotateY(180deg)`, parent); return b; };
      const slot = () => { const s = mk('div', `position:relative;width:${px(CW)};height:${px(CH)};perspective:${px(CW * 6)}`, row); const inner = mk('div', 'position:absolute;inset:0;transform-style:preserve-3d', s); return { s, inner }; };
      const pos = el.pos || 0, guessed = !!el.last;
      const A = slot(), B = slot();
      if (guessed) { face(deck[pos - 1], A.inner); face(deck[pos], B.inner); back(B.inner); }
      else { face(deck[pos], A.inner); back(B.inner); B.inner.style.transform = 'rotateY(180deg)'; }
      A.s.style.opacity = guessed ? '.8' : '1';
      const res = mk('div', `margin-top:${px(el.h * 0.045)};font:800 ${px(el.h * 0.07)} ${FONT};min-height:1.2em;text-shadow:0 6px 24px rgba(0,0,0,.4)`, box);
      const streak = mk('div', `font:700 ${px(el.h * 0.04)} ${FONT};opacity:.8`, box, 'Streak ' + (el.streak || 0) + '  ·  Best ' + (el.best || 0));
      const RES = { right: ['Correct!', '#5cf2a0'], wrong: ['Wrong!', '#ff7a7f'], same: ['Same card — free go', '#ffd76a'] };
      const showRes = () => { if (!el.last) return; const [t, c] = RES[el.last.res]; res.textContent = t; res.style.color = c; };
      if (guessed && opts.again && opts.op && (opts.op === 'hi' || opts.op === 'lo') && animOK(el, opts)) {
        anim(A.s, [{ transform: `translateX(${px(CW + el.w * 0.06)})`, opacity: 1 }, { transform: 'none', opacity: 0.8 }], { duration: 450, easing: 'cubic-bezier(.2,.9,.3,1)' });
        anim(B.inner, [{ transform: 'translateY(-40px) rotateY(180deg)' }, { transform: 'translateY(-60px) rotateY(90deg)', offset: 0.5 }, { transform: 'none' }], { duration: 650, delay: 250, fill: 'backwards', easing: 'cubic-bezier(.3,.7,.3,1)' });
        G.sfx('flip', el);
        setTimeout(() => { showRes(); pop(res, 1.2); G.sfx(el.last.res === 'right' ? 'ding' : el.last.res === 'wrong' ? 'buzz' : 'soft', el); if (el.last.res === 'right') pop(streak, 1.2); else if (el.last.res === 'wrong') shake(B.s); }, 900);
      } else showRes();
      return { update() { return 'rerender'; } };
    }
  };

  // ---------------- Rock, paper, scissors ----------------
  const RPS = [
    { name: 'Rock', art: '<path d="M12 56c-3-12 3-24 13-31 7-5 15-7 23-5 10 2 18 9 20 19 2 11-3 21-13 26-11 6-26 6-35 1-4-2-7-5-8-10z" fill="#8f98ab"/><path d="M25 25c7-5 15-7 23-5 10 2 18 9 20 19-6-6-13-9-21-9-9 0-16 3-22 8z" fill="#b9c1d0"/><path d="M14 58c8 6 22 8 34 4 8-3 14-8 17-15-1 9-6 16-14 20-11 6-26 6-35 1z" fill="#6f788c"/>' },
    { name: 'Paper', art: '<path d="M20 10h30l14 14v46H20z" fill="#fff"/><path d="M50 10v14h14" fill="#dfe4ee"/><path d="M28 34h28M28 42h28M28 50h28M28 58h18" stroke="#9fb3d9" stroke-width="2.5" stroke-linecap="round"/>' },
    { name: 'Scissors', art: '<path d="M33 40L60 12M47 40L20 12" stroke="#cfd6e3" stroke-width="5" stroke-linecap="round"/><path d="M33 40L60 12M47 40L20 12" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="27" cy="58" r="10" fill="none" stroke="#ff5a8a" stroke-width="5"/><circle cx="53" cy="58" r="10" fill="none" stroke="#ff5a8a" stroke-width="5"/><path d="M33 40l-3 10M47 40l3 10" stroke="#ff5a8a" stroke-width="5" stroke-linecap="round"/><circle cx="40" cy="40" r="3" fill="#6b7488"/>' }
  ];
  const rps = {
    name: 'Rock, paper, scissors', icon: 'hand', cat: 'Games', bg: '#231942', accent: ['#9b5de5', '#e0457b', '#3d7bfd'],
    desc: 'The class plays against the computer: “Rock… paper… scissors… shoot!” counts down on screen, then the computer’s pick is revealed.',
    defaults: () => ({ title: 'Beat the computer!', pick: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }],
    controls: el => [{ buttons: [{ label: 'Play', op: 'play', primary: true, big: true }] }, { label: el.pick !== null && el.pick !== undefined ? 'Computer chose ' + RPS[el.pick].name : '' }],
    apply(el, op) { if (op === 'play') el.pick = rnd(3); return {}; },
    render(box, el, opts) {
      title(box, el);
      const S = el.h * 0.46;
      const stage = mk('div', `width:${px(S)};height:${px(S)};border-radius:50%;${glass(S / 2)};display:flex;align-items:center;justify-content:center`, box);
      const art = mk('div', `width:72%;height:72%`, stage);
      const label = mk('div', `margin-top:${px(el.h * 0.05)};font:800 ${px(el.h * 0.09)} ${FONT};letter-spacing:.04em;min-height:1.2em;text-shadow:0 6px 24px rgba(0,0,0,.4)`, box);
      const showPick = p => { if (p === null || p === undefined) { art.innerHTML = ''; mk('div', `width:100%;height:100%;display:flex;align-items:center;justify-content:center;font:800 ${px(S * 0.45)} ${FONT};opacity:.6`, art, '?'); label.textContent = ''; return; } art.innerHTML = svg(RPS[p].art, '0 0 80 80'); label.textContent = RPS[p].name + '!'; };
      showPick(el.pick);
      let timers = [];
      return {
        update(n, op) {
          if (op !== 'play') return;
          timers.forEach(clearTimeout); timers = [];
          if (reduced(n)) { showPick(n.pick); G.sfx('ding', n); return; }
          art.innerHTML = svg(RPS[0].art, '0 0 80 80');
          ['Rock…', 'Paper…', 'Scissors…', 'Shoot!'].forEach((w, i) => timers.push(setTimeout(() => {
            label.textContent = w; pop(label, 1.15, 300); G.sfx(i < 3 ? 'pop' : 'whoosh', n);
            if (i < 3) anim(art, [{ transform: 'translateY(0) rotate(0)' }, { transform: `translateY(${px(-S * 0.12)}) rotate(-12deg)` }, { transform: 'translateY(0) rotate(0)' }], { duration: 420, easing: 'ease-in-out' });
          }, i * 520)));
          timers.push(setTimeout(() => { showPick(n.pick); anim(art, [{ transform: 'scale(.3) rotate(-30deg)', opacity: 0 }, { transform: 'scale(1.12) rotate(6deg)', opacity: 1, offset: 0.7 }, { transform: 'none' }], { duration: 550, easing: 'ease-out' }); pop(stage, 1.06); G.sfx('ding', n); }, 4 * 520 + 120));
        },
        destroy() { timers.forEach(clearTimeout); }
      };
    }
  };

  // ---------------- Hands-up poll ----------------
  const pollNorm = el => { el.options = el.options || []; el.votes = (el.votes || []).slice(0, el.options.length); while (el.votes.length < el.options.length) el.votes.push(0); };
  const poll = {
    name: 'Hands-up poll', icon: 'bars', cat: 'Classroom', bg: '#102a43', setupFirst: true, accent: ['#3d7bfd', '#20b2aa', '#f5a623'],
    desc: 'Count hands for each option and watch the bars race. Hide the results until you’re ready to reveal.',
    defaults: () => ({ title: 'Which should we choose?', options: ['Option A', 'Option B', 'Option C'], votes: [0, 0, 0], show: true }),
    fields: [{ key: 'title', label: 'Question', type: 'text' }, { key: 'options', label: 'Options (one per line, up to 6)', type: 'list', max: 6 }],
    onEdit: el => pollNorm(el),
    controls: el => { pollNorm(el); return [...el.options.map((o, i) => ({ label: o, value: el.votes[i], color: COLORS[i % COLORS.length], set: { op: 'vote', args: { i }, key: 'n' }, buttons: steps('vote', { i }, 'n', STEPS) })), { buttons: [{ label: el.show ? 'Hide results' : 'Show results', op: 'show' }, { label: 'Reset', op: 'reset', confirm: 'Set every count back to 0?' }] }]; },
    apply(el, op, a) { pollNorm(el); if (op === 'vote') el.votes[a.i] = Math.max(0, el.votes[a.i] + a.n); if (op === 'reset') el.votes = el.votes.map(() => 0); if (op === 'show') el.show = !el.show; return { i: a && a.i }; },
    render(box, el, opts) {
      pollNorm(el);
      title(box, el);
      const n = el.options.length, rh = Math.min(el.h * 0.11, el.h * 0.62 / Math.max(1, n));
      const list = mk('div', `width:80%;display:flex;flex-direction:column;gap:${px(rh * 0.28)};margin-top:${px(el.h * 0.02)}`, box);
      const rows = el.options.map((o, i) => {
        const col = COLORS[i % COLORS.length];
        const r = mk('div', `position:relative;height:${px(rh)};border-radius:${px(rh * 0.3)};background:rgba(255,255,255,.07);overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)`, list);
        const bar = mk('div', `position:absolute;inset:0;background:linear-gradient(90deg,${shade(col, -0.15)},${col});transform-origin:left;transform:scaleX(0);transition:transform .8s cubic-bezier(.2,.9,.25,1)`, r);
        const lab = mk('div', `position:absolute;left:${px(rh * 0.35)};top:0;bottom:0;display:flex;align-items:center;font:800 ${px(rh * 0.42)} ${FONT};text-shadow:0 2px 10px rgba(0,0,0,.35);max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`, r, o);
        const cnt = mk('div', `position:absolute;right:${px(rh * 0.35)};top:0;bottom:0;display:flex;align-items:center;gap:${px(rh * 0.25)};font:800 ${px(rh * 0.42)} ${FONT};font-variant-numeric:tabular-nums;text-shadow:0 2px 10px rgba(0,0,0,.35)`, r);
        const num = mk('span', null, cnt), pct = mk('span', `font-weight:600;opacity:.75;font-size:${px(rh * 0.32)}`, cnt);
        if (animOK(el, opts) && !opts.again) enter(r, i, 'translateX(-60px)');
        return { r, bar, num, pct, shown: el.votes[i], stop: null };
      });
      const paint = (m, animate) => {
        pollNorm(m);
        const tot = m.votes.reduce((a, b) => a + b, 0), mx = Math.max(1, ...m.votes), top = Math.max(...m.votes);
        rows.forEach((row, i) => {
          const v = m.votes[i] || 0;
          row.bar.style.transform = `scaleX(${m.show ? (v / mx * 0.98).toFixed(4) : 0})`;
          row.r.style.boxShadow = m.show && top > 0 && v === top ? `inset 0 0 0 ${px(rh * 0.04)} rgba(255,255,255,.75),0 0 ${px(rh * 0.4)} ${alpha(COLORS[i % COLORS.length], 0.5)}` : 'inset 0 0 0 1px rgba(255,255,255,.1)';
          row.pct.textContent = m.show && tot ? Math.round(v / tot * 100) + '%' : '';
          if (!m.show) { row.num.textContent = '?'; row.shown = null; return; }
          if (row.shown !== v) { const from = row.shown === null || row.shown === undefined ? 0 : row.shown; row.shown = v; if (row.stop) row.stop(); if (animate) row.stop = tween(500, k => { row.num.textContent = Math.round(from + (v - from) * k); }); else row.num.textContent = v; }
        });
      };
      paint(el, false);
      return { update(m, op) { if (m.options.length !== rows.length) return 'rerender'; paint(m, !reduced(m)); if (op === 'vote') G.sfx('pop', m); if (op === 'show' && m.show) G.sfx('win', m); } };
    }
  };

  // ---------------- Countdown to a date ----------------
  const dateTarget = el => { const d = String(el.date || ''), t = /^\d{1,2}:\d{2}$/.test(el.time || '') ? el.time : '00:00'; const v = new Date(d + 'T' + t.padStart(5, '0')); return isNaN(v) ? null : v; };
  const daysuntil = {
    name: 'Countdown to a date', icon: 'calendar', cat: 'Presentation', bg: '#1b263b', accent: ['#3d7bfd', '#9b5de5', '#20b2aa'],
    desc: 'Days, hours, minutes and seconds until an event — holidays, the formal, sports day. The numbers tick over with a smooth flip.',
    defaults: () => { const d = new Date(Date.now() + 30 * 864e5); return { title: 'Countdown to the holidays', date: d.toISOString().slice(0, 10), time: '15:00', endText: 'It’s here!' }; },
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Time', type: 'time' }, { key: 'endText', label: 'Text when it arrives', type: 'text' }],
    controls: () => [],
    apply() { return {}; },
    render(box, el, opts) {
      title(box, el, 0.08);
      const row = mk('div', `display:flex;gap:${px(el.w * 0.022)};margin-top:${px(el.h * 0.03)}`, box);
      const T = Math.min(el.h * 0.3, el.w * 0.18);
      const units = ['Days', 'Hours', 'Minutes', 'Seconds'].map((u, i) => {
        const col = mk('div', 'display:flex;flex-direction:column;align-items:center', row);
        const card = mk('div', `position:relative;width:${px(T * (i === 0 ? 1.25 : 1))};height:${px(T)};${glass(T * 0.14)};overflow:hidden;display:flex;align-items:center;justify-content:center`, col);
        mk('div', 'position:absolute;left:0;right:0;top:50%;height:2px;background:rgba(0,0,0,.25)', card);
        const v = mk('div', `font:800 ${px(T * 0.55)} ${FONT};font-variant-numeric:tabular-nums`, card);
        mk('div', `margin-top:${px(el.h * 0.02)};font:700 ${px(el.h * 0.032)} ${FONT};letter-spacing:.2em;text-transform:uppercase;opacity:.7`, col, u);
        if (animOK(el, opts) && !opts.again) enter(card, i);
        return { v, last: null };
      });
      const end = mk('div', `margin-top:${px(el.h * 0.04)};font:800 ${px(el.h * 0.07)} ${FONT};min-height:1.2em`, box);
      let tm = 0;
      const tickNow = () => {
        const tgt = dateTarget(el);
        let ms = tgt ? tgt - Date.now() : 0; const done = !tgt || ms <= 0; ms = Math.max(0, ms);
        const s = Math.floor(ms / 1000), vals = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60];
        units.forEach((u, i) => { const txt = i === 0 ? String(vals[i]) : String(vals[i]).padStart(2, '0'); if (u.last !== txt) { const first = u.last === null; u.last = txt; u.v.textContent = txt; if (!first && animOK(el, opts)) anim(u.v, [{ transform: 'translateY(-35%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1.2)' }); } });
        end.textContent = !tgt ? 'Pick a date in the editor' : done ? (el.endText || '') : '';
        if (isLive(opts) && !done && box.isConnected) tm = setTimeout(tickNow, 1000 - (Date.now() % 1000) + 5);
      };
      tickNow();
      return { update() {}, destroy() { clearTimeout(tm); } };
    }
  };

  // ---------------- Mystery reveal ----------------
  const GRIDS = { '4x3': [4, 3], '6x4': [6, 4], '8x5': [8, 5] };
  const mystery = {
    name: 'Mystery reveal', icon: 'eye', cat: 'Games', bg: '#14142b', setupFirst: true, accent: ['#9b5de5', '#3d7bfd', '#f5a623'],
    desc: 'A picture (or answer) hidden behind numbered tiles. Remove tiles one at a time — who can guess it first?',
    defaults: () => ({ title: '', image: '', answer: 'What is it?', grid: '4x3', opened: [], order: null }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'image', label: 'Hidden picture', type: 'image' }, { key: 'answer', label: 'Answer (shown when everything is revealed)', type: 'text' }, { key: 'grid', label: 'Tiles', type: 'select', options: [['4x3', '12'], ['6x4', '24'], ['8x5', '40']] }],
    onEdit: el => { el.opened = []; el.order = null; },
    size: el => { const [c, r] = GRIDS[el.grid] || GRIDS['4x3']; return { c, r, n: c * r }; },
    controls: el => { const { n } = mystery.size(el); return [{ buttons: [{ label: 'Remove a tile', op: 'one', primary: true, big: true }, { label: 'Reveal all', op: 'all' }, { label: 'Cover again', op: 'cover' }] }, { label: (el.opened || []).length + ' of ' + n + ' tiles removed' }]; },
    apply(el, op) {
      const { n } = mystery.size(el);
      if (!el.order || el.order.length !== n || op === 'cover') { el.order = shuffle([...Array(n).keys()]); el.opened = []; }
      if (op === 'one') { const nx = el.order.find(i => !el.opened.includes(i)); if (nx === undefined) return { empty: true }; el.opened.push(nx); return { i: nx }; }
      if (op === 'all') { const was = el.opened.slice(); el.opened = [...Array(n).keys()]; return { all: el.opened.filter(i => !was.includes(i)) }; }
      return {};
    },
    render(box, el, opts) {
      title(box, el);
      const { c, r, n } = mystery.size(el);
      const H = el.h * (el.title ? 0.66 : 0.74), W = Math.min(el.w * 0.84, H * 16 / 9);
      const frame = mk('div', `position:relative;width:${px(W)};height:${px(H)};border-radius:${px(el.h * 0.025)};overflow:hidden;background:#0c0f1c;box-shadow:0 30px 80px rgba(0,0,0,.5)`, box);
      if (el.image) { const img = mk('img', 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover', frame); img.src = (opts.mediaUrl || (f => f))(el.image); img.draggable = false; }
      else mk('div', `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:5%;font:800 ${px(el.h * 0.11)} ${FONT};background:radial-gradient(circle,#2b3a67,#121a33)`, frame, el.answer || '');
      const grid = mk('div', `position:absolute;inset:0;display:grid;grid-template-columns:repeat(${c},1fr);grid-template-rows:repeat(${r},1fr);gap:${px(el.h * 0.006)};padding:${px(el.h * 0.006)};perspective:${px(W * 2)}`, frame);
      const opened = el.opened || [];
      const tiles = Array.from({ length: n }, (_, i) => {
        const col = COLORS[(i + Math.floor(i / c)) % COLORS.length];
        const t = mk('div', `border-radius:${px(el.h * 0.012)};background:linear-gradient(145deg,${shade(col, 0.12)},${shade(col, -0.25)});display:flex;align-items:center;justify-content:center;font:800 ${px(H / r * 0.36)} ${FONT};color:rgba(255,255,255,.92);text-shadow:0 2px 8px rgba(0,0,0,.3);box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 4px 12px rgba(0,0,0,.25)`, grid, String(i + 1));
        if (opened.includes(i)) t.style.opacity = '0';
        return t;
      });
      const cap = mk('div', `margin-top:${px(el.h * 0.03)};font:800 ${px(el.h * 0.06)} ${FONT};min-height:1.2em;opacity:${el.image && opened.length === n ? 1 : 0};transition:opacity .4s`, box, el.image ? (el.answer || '') : '');
      const removeTile = (i, delay, m) => { const t = tiles[i]; if (!t) return; if (reduced(m)) { t.style.opacity = '0'; return; } const a = anim(t, [{ transform: 'none', opacity: 1 }, { transform: 'rotateY(90deg) scale(.7)', opacity: 0 }], { duration: 480, delay: delay || 0, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'forwards' }); if (a) a.onfinish = () => { t.style.opacity = '0'; }; else t.style.opacity = '0'; };
      return {
        update(m, op, info) {
          if (op === 'cover') return 'rerender';
          if (op === 'one' && info && info.i !== undefined) { removeTile(info.i, 0, m); G.sfx('flip', m); }
          if (op === 'all' && info && info.all) { info.all.forEach((i, k) => removeTile(i, k * 35, m)); G.sfx('whoosh', m); }
          if ((m.opened || []).length === n) setTimeout(() => { if (m.image) { cap.style.opacity = '1'; pop(cap, 1.15); } G.sfx('win', m); }, op === 'all' ? 600 : 400);
        }
      };
    }
  };

  // ---------------- Prompt cards ----------------
  const prompts = {
    name: 'Prompt cards', icon: 'cards', cat: 'Games', bg: '#2b1d3f', setupFirst: true, accent: ['#e0457b', '#9b5de5', '#f5a623'],
    desc: 'A deck of cards that flip over one at a time — charades, Pictionary words, discussion starters, “would you rather”, brain-break challenges.',
    defaults: () => ({ title: 'Charades', prompts: ['Brushing your teeth', 'Riding a bike', 'A penguin', 'Baking a cake', 'Playing the guitar', 'A superhero', 'Building a snowman'], pos: -1, order: null, shuffle: true }),
    fields: [{ key: 'title', label: 'Deck name (on the back of the cards)', type: 'text' }, { key: 'prompts', label: 'Cards (one per line)', type: 'list' }, { key: 'shuffle', label: 'Shuffle the deck', type: 'check' }],
    onEdit: el => { el.pos = -1; el.order = null; },
    controls: el => [{ buttons: [{ label: 'Next card', op: 'next', primary: true, big: true }, { label: 'Back', op: 'prev' }, { label: 'Shuffle', op: 'mix' }] }, { label: el.pos >= 0 ? 'Card ' + (el.pos + 1) + ' of ' + (el.prompts || []).length : 'Deck face down' }],
    apply(el, op) {
      const n = (el.prompts || []).length;
      const mix = () => { el.order = el.shuffle === false ? [...Array(n).keys()] : shuffle([...Array(n).keys()]); el.pos = -1; };
      if (!el.order || el.order.length !== n || op === 'mix') mix();
      if (op === 'next') { if (el.pos + 1 >= n) { mix(); } el.pos++; }
      if (op === 'prev') el.pos = Math.max(-1, el.pos - 1);
      return {};
    },
    render(box, el, opts) {
      const list = el.prompts || [], ord = el.order && el.order.length === list.length ? el.order : [...Array(list.length).keys()];
      const CW = el.w * 0.46, CH = el.h * 0.62;
      const wrap = mk('div', `position:relative;width:${px(CW)};height:${px(CH)};perspective:${px(CW * 4)}`, box);
      const left = list.length - Math.max(0, (+el.pos || 0) + 1);
      for (let k = Math.min(3, Math.max(0, left - 1)); k > 0; k--) mk('div', `position:absolute;inset:0;border-radius:${px(el.h * 0.04)};background:#3a2a5c;transform:translate(${px(k * el.h * 0.012)},${px(k * el.h * 0.012)});box-shadow:0 10px 30px rgba(0,0,0,.35)`, wrap);
      const card = mk('div', `position:absolute;inset:0;transform-style:preserve-3d;transform:rotateY(${el.pos >= 0 ? 180 : 0}deg)`, wrap);
      const back = mk('div', `position:absolute;inset:0;border-radius:${px(el.h * 0.04)};backface-visibility:hidden;background:radial-gradient(circle at 30% 20%,#e0457b,#9b5de5 60%,#5a2ea6);box-shadow:0 30px 80px rgba(0,0,0,.45),inset 0 0 0 ${px(el.h * 0.012)} rgba(255,255,255,.85);display:flex;align-items:center;justify-content:center;text-align:center;padding:8%`, card);
      mk('div', `font:800 ${px(el.h * 0.085)} ${FONT};text-shadow:0 4px 20px rgba(0,0,0,.35)`, back, el.title || 'Cards');
      const txt = el.pos >= 0 ? list[ord[el.pos]] || '' : '';
      const fs = el.h * clamp(0.5 / Math.sqrt(Math.max(1, txt.length)), 0.05, 0.11);
      mk('div', `position:absolute;inset:0;border-radius:${px(el.h * 0.04)};backface-visibility:hidden;transform:rotateY(180deg);background:linear-gradient(160deg,#ffffff,#eef0f6);color:#1a1530;box-shadow:0 30px 80px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;text-align:center;padding:8%;font:800 ${px(fs)} ${FONT};line-height:1.2`, card, txt);
      mk('div', `margin-top:${px(el.h * 0.05)};font:700 ${px(el.h * 0.036)} ${FONT};opacity:.7`, box, el.pos >= 0 ? (el.pos + 1) + ' / ' + list.length : list.length + ' cards');
      if (opts.again && animOK(el, opts) && opts.op === 'next') {
        anim(card, [{ transform: `translate(${px(el.h * 0.03)},${px(el.h * 0.03)}) rotateY(0deg)` }, { transform: `translate(0,${px(-el.h * 0.05)}) rotateY(90deg) scale(1.04)`, offset: 0.5 }, { transform: 'rotateY(180deg)' }], { duration: 700, easing: 'cubic-bezier(.3,.7,.3,1)' });
        G.sfx('flip', el);
      } else if (opts.again && animOK(el, opts) && opts.op === 'mix') { anim(wrap, [{ transform: 'rotate(0)' }, { transform: 'rotate(-4deg) translateX(-3%)' }, { transform: 'rotate(4deg) translateX(3%)' }, { transform: 'none' }], { duration: 500 }); G.sfx('rattle', el); }
      return { update() { return 'rerender'; } };
    }
  };

  // ---------------- Would you rather ----------------
  const wyr = {
    name: 'Would you rather', icon: 'split', cat: 'Games', bg: '#14213d', setupFirst: true, accent: ['#e0457b', '#3d7bfd', '#9b5de5'],
    desc: 'Two choices side by side with a big “OR”. Count the hands for each side, then reveal which side won.',
    defaults: () => ({ title: 'Would you rather…', pairs: ['Be able to fly | Be invisible', 'Live by the beach | Live in the mountains', 'Only eat pizza | Only eat pasta'], index: 0, a: 0, b: 0, show: false }),
    fields: [{ key: 'title', label: 'Title', type: 'text' }, { key: 'pairs', label: 'Choices (one pair per line: option A | option B)', type: 'list' }],
    onEdit: el => { el.index = 0; el.a = 0; el.b = 0; el.show = false; },
    pair: el => { const p = splitPair((el.pairs || [])[(+el.index || 0) % Math.max(1, (el.pairs || []).length)] || ''); return [p[0] || 'Option A', p[1] || 'Option B']; },
    controls: el => { const [A, B] = wyr.pair(el); return [{ label: A, value: el.a || 0, color: '#e0457b', set: { op: 'vote', args: { s: 'a' }, key: 'n' }, buttons: steps('vote', { s: 'a' }, 'n', STEPS) }, { label: B, value: el.b || 0, color: '#3d7bfd', set: { op: 'vote', args: { s: 'b' }, key: 'n' }, buttons: steps('vote', { s: 'b' }, 'n', STEPS) }, { buttons: [{ label: el.show ? 'Hide votes' : 'Show votes', op: 'show', primary: !el.show }, { label: '‹ Back', op: 'prev' }, { label: 'Next ›', op: 'next' }, { label: 'Reset votes', op: 'reset' }] }, { label: 'Question ' + ((+el.index || 0) + 1) + ' of ' + (el.pairs || []).length }]; },
    apply(el, op, a) { if (op === 'vote') el[a.s] = Math.max(0, (el[a.s] || 0) + a.n); if (op === 'show') el.show = !el.show; if (op === 'next') { el.index = ((+el.index || 0) + 1) % Math.max(1, (el.pairs || []).length); el.a = 0; el.b = 0; el.show = false; } if (op === 'prev') { const n = Math.max(1, (el.pairs || []).length); el.index = ((+el.index || 0) - 1 + n) % n; el.a = 0; el.b = 0; el.show = false; } if (op === 'reset') { el.a = 0; el.b = 0; } return {}; },
    render(box, el, opts) {
      title(box, el);
      const [A, B] = wyr.pair(el);
      const row = mk('div', `position:relative;display:flex;gap:${px(el.w * 0.025)};width:88%;height:${px(el.h * (el.title ? 0.62 : 0.72))}`, box);
      const half = (txt, col, from, side) => {
        const c = mk('div', `position:relative;flex:1;border-radius:${px(el.h * 0.04)};overflow:hidden;background:linear-gradient(160deg,${shade(col, 0.1)},${shade(col, -0.35)});box-shadow:0 30px 80px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.25);transition:transform .6s cubic-bezier(.2,1.3,.4,1),filter .5s`, row);
        const fill = mk('div', 'position:absolute;left:0;right:0;bottom:0;height:100%;background:rgba(255,255,255,.16);transform-origin:bottom;transform:scaleY(0);transition:transform .9s cubic-bezier(.2,.9,.25,1)', c);
        mk('div', `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:${side === 'a' ? '10% 16% 10% 8%' : '10% 8% 10% 16%'};font:800 ${px(el.h * clamp(0.42 / Math.sqrt(Math.max(1, txt.length)), 0.045, 0.085))} ${FONT};line-height:1.15;text-shadow:0 4px 20px rgba(0,0,0,.35)`, c, txt);
        const pct = mk('div', `position:absolute;left:0;right:0;bottom:${px(el.h * 0.04)};text-align:center;font:800 ${px(el.h * 0.07)} ${FONT};opacity:0;transition:opacity .4s`, c);
        if (animOK(el, opts)) anim(c, [{ opacity: 0, transform: `translateX(${from})` }, { opacity: 1, transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.2,.9,.3,1)' });
        return { c, fill, pct };
      };
      const LA = half(A, '#e0457b', '-80px', 'a'), LB = half(B, '#3d7bfd', '80px', 'b');
      const orS = el.h * 0.15;
      const or = mk('div', `position:absolute;left:50%;top:50%;width:${px(orS)};height:${px(orS)};margin:${px(-orS / 2)} 0 0 ${px(-orS / 2)};border-radius:50%;background:#fff;color:#141a2a;display:flex;align-items:center;justify-content:center;font:900 ${px(orS * 0.36)} ${FONT};box-shadow:0 14px 40px rgba(0,0,0,.45);z-index:2`, row, 'OR');
      if (animOK(el, opts)) anim(or, [{ transform: 'scale(0) rotate(-90deg)' }, { transform: 'scale(1.15) rotate(8deg)', offset: 0.7 }, { transform: 'none' }], { duration: 600, delay: 250, fill: 'backwards' });
      const paint = (m, animate) => {
        const a = m.a || 0, b = m.b || 0, t = a + b;
        [[LA, a, a > b], [LB, b, b > a]].forEach(([L, v, win]) => {
          L.fill.style.transform = `scaleY(${m.show && t ? (v / t).toFixed(4) : 0})`;
          L.pct.style.opacity = m.show ? '1' : '0'; L.pct.textContent = t ? Math.round(v / t * 100) + '%' : '0%';
          L.c.style.transform = m.show && win ? 'scale(1.03)' : 'none';
          L.c.style.filter = m.show && t && !win && a !== b ? 'saturate(.5) brightness(.8)' : 'none';
        });
        if (animate && m.show) G.sfx('win', m);
      };
      paint(el, false);
      return { update(m, op) { if (op === 'next') return 'rerender'; paint(m, op === 'show' && !reduced(m)); if (op === 'vote') G.sfx('pop', m); } };
    }
  };

  // ---------------- Celebration ----------------
  const celebrate = {
    name: 'Celebration', icon: 'party', cat: 'Presentation', bg: '#0b0f24', accent: ['#f5a623', '#e0457b', '#9b5de5'],
    desc: 'A big golden headline with fireworks or confetti — winners, birthdays, awards, the end of a great term. Fire it again any time.',
    defaults: () => ({ headline: 'Congratulations!', sub: 'You did it', style: 'fireworks' }),
    fields: [{ key: 'headline', label: 'Headline', type: 'text' }, { key: 'sub', label: 'Smaller line', type: 'text' }, { key: 'style', label: 'Effect', type: 'select', options: [['fireworks', 'Fireworks'], ['confetti', 'Confetti'], ['none', 'Just the text']] }],
    controls: () => [{ buttons: [{ label: 'Celebrate!', op: 'fire', primary: true, big: true }] }],
    apply() { return {}; },
    render(box, el, opts) {
      const cv = mk('canvas', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none', box);
      const head = mk('div', `position:relative;font:900 ${px(el.h * clamp(2.3 / Math.max(6, (el.headline || '').length), 0.08, 0.2))} ${FONT};text-align:center;max-width:90%;line-height:1.05;background:linear-gradient(180deg,#fff7d1 0%,#ffd76a 45%,#f2a91c 75%,#c7830f 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 8px 30px rgba(0,0,0,.45))`, box, el.headline || '');
      const sub = el.sub ? mk('div', `position:relative;margin-top:${px(el.h * 0.035)};font:700 ${px(el.h * 0.06)} ${FONT};text-align:center;opacity:.92;text-shadow:0 4px 20px rgba(0,0,0,.45)`, box, el.sub) : null;
      let raf = 0, parts = [], rockets = [], timers = [], running = false;
      const q = clamp(opts.pxScale || 1, 0.5, 2), W = Math.round(el.w * q), H = Math.round(el.h * q); cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      const HUES = ['#ffd76a', '#ff5a8a', '#4da3ff', '#5cf2a0', '#c38bff', '#ffffff', '#ff9f43'];
      const burst = (x, y) => { const col = HUES[rnd(HUES.length)], col2 = HUES[rnd(HUES.length)], n = 70 + rnd(40); for (let i = 0; i < n; i++) { const a = Math.PI * 2 * i / n + Math.random() * 0.1, sp = (2 + Math.random() * 3.4) * (H / 540); parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 0.008 + Math.random() * 0.01, col: i % 3 ? col : col2, r: (1.8 + Math.random() * 1.8) * (H / 540) }); } G.sfx('boom', el); };
      const launch = () => { if (!box.isConnected) return; rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H, vy: -(H * (0.02 + Math.random() * 0.006)), ty: H * (0.08 + Math.random() * 0.26) }); if (!running) { running = true; raf = requestAnimationFrame(loop); } };
      const loop = () => {
        if (!box.isConnected) { running = false; return; }
        ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        rockets = rockets.filter(r => { r.y += r.vy; r.vy *= 0.985; ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(r.x, r.y, 1.6 * (H / 540), 0, 7); ctx.fill(); if (r.y <= r.ty || r.vy > -1) { burst(r.x, r.y); return false; } return true; });
        parts = parts.filter(p => { p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.035 * (H / 540); p.x += p.vx; p.y += p.vy; p.life -= p.decay; if (p.life <= 0) return false; ctx.globalAlpha = Math.min(1, p.life * 1.4); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); return true; });
        ctx.globalAlpha = 1;
        if (parts.length || rockets.length) raf = requestAnimationFrame(loop); else { running = false; ctx.clearRect(0, 0, W, H); }
      };
      const fire = m => {
        if (!animOK(m, opts)) return;
        anim(head, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 600, easing: 'cubic-bezier(.2,1.4,.4,1)' });
        if (m.style === 'confetti') { if (G.celebrate) G.celebrate(); G.sfx('win', m); return; }
        if (m.style === 'none') { G.sfx('win', m); return; }
        launch();
        for (let i = 1; i < 7; i++) timers.push(setTimeout(launch, i * 380 + rnd(200)));
      };
      if (animOK(el, opts) && !opts.again) {
        anim(head, [{ opacity: 0, transform: 'scale(.5) translateY(40px)' }, { opacity: 1, transform: 'scale(1.06)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 800, easing: 'cubic-bezier(.2,.9,.3,1)' });
        if (sub) enter(sub, 6);
        timers.push(setTimeout(() => fire(el), 450));
      }
      return { update(m, op) { if (op === 'fire') fire(m); }, destroy() { cancelAnimationFrame(raf); timers.forEach(clearTimeout); running = false; } };
    }
  };

  // ---------------- Wordle ----------------
  // Standard scoring, including repeated letters: greens first, then yellows from what's left.
  const wordleScore = (guess, word) => {
    const res = Array(guess.length).fill('x'), left = {};
    for (let i = 0; i < word.length; i++) if (guess[i] === word[i]) res[i] = 'g'; else left[word[i]] = (left[word[i]] || 0) + 1;
    for (let i = 0; i < guess.length; i++) if (res[i] !== 'g' && left[guess[i]]) { res[i] = 'y'; left[guess[i]]--; }
    return res;
  };
  const wClean = v => String(v || '').toUpperCase().replace(/[^A-Z]/g, '');
  const WCOL = { g: '#3aa859', y: '#d4a017', x: '#3a3f4f' };
  const wState = el => { const word = wClean(el.word), g = el.guesses || []; const won = g.length > 0 && g[g.length - 1] === word; const max = clamp(+el.maxGuesses || 6, 3, 8); return { word, g, won, lost: !won && g.length >= max, max }; };
  const wordle = {
    name: 'Wordle', icon: 'wordle', cat: 'Games', bg: '#121418', setupFirst: true, accent: ['#3aa859', '#d4a017', '#3d7bfd'],
    desc: 'Type a secret word, then type the audience’s guesses — letters appear on the big screen as you type. On a touch screen, people can tap the keyboard and press Enter themselves.',
    defaults: () => ({ title: '', word: 'PLANT', maxGuesses: 6, guesses: [], typing: '', shown: false, keyboard: true, touch: true }),
    fields: [{ key: 'word', label: 'Secret word (3–10 letters)', type: 'text', reset: true }, { key: 'maxGuesses', label: 'Guesses allowed', type: 'select', options: [[5, '5'], [6, '6'], [7, '7'], [8, '8']] }, { key: 'title', label: 'Title (optional)', type: 'text' }, { key: 'keyboard', label: 'Show the keyboard', type: 'check' }, { key: 'touch', label: 'Touch screen: people can tap the letters and Enter', type: 'check', def: true }],
    onEdit: el => { el.word = wClean(el.word).slice(0, 10); el.guesses = []; el.typing = ''; el.shown = false; },
    controls: el => { const s = wState(el), over = s.won || s.lost || el.shown; return [
      { input: { placeholder: over ? 'Game over — set a new word below' : 'Type the guess (' + s.word.length + ' letters) — it shows as you type', op: 'guess', liveOp: 'type', len: s.word.length, disabled: over, button: 'Enter', value: el.typing || '' } },
      { label: s.won ? 'Solved in ' + s.g.length + '!' : s.lost ? 'Out of guesses' : 'Guess ' + (s.g.length + 1) + ' of ' + s.max },
      { buttons: [{ label: 'Reveal word', op: 'show', disabled: over }, { label: 'Undo guess', op: 'undo', disabled: !s.g.length }, { label: 'Clear board', op: 'clear' }] },
      { input: { placeholder: 'New secret word', op: 'newword', button: 'Start', secret: true } }]; },
    apply(el, op, a) {
      el.guesses = el.guesses || []; el.typing = el.typing || '';
      const s = wState(el), over = s.won || s.lost || el.shown, len = s.word.length;
      if (op === 'type') { if (over) return { error: 'This game is over — set a new word', quiet: true }; el.typing = wClean(a.text).slice(0, len); return { typing: true }; }
      if (op === 'key') {
        if (over) return { error: 'over', quiet: true };
        if (a.k === 'back') { el.typing = el.typing.slice(0, -1); return { typing: true }; }
        if (a.k !== 'enter') { const k = wClean(a.k).slice(0, 1); if (!k || el.typing.length >= len) return { error: 'full', quiet: true }; el.typing += k; return { typing: true, added: true }; }
        op = 'guess'; a = { text: el.typing };
      }
      if (op === 'guess') {
        const g = wClean(a.text !== undefined ? a.text : el.typing);
        if (over) return { error: 'This game is over — set a new word' };
        if (g.length !== len) return { error: 'The guess needs ' + len + ' letters', shake: true };
        el.guesses.push(g); el.typing = ''; const n = wState(el); return { row: el.guesses.length - 1, won: n.won, lost: n.lost };
      }
      if (op === 'undo') { el.guesses.pop(); el.shown = false; el.typing = ''; }
      if (op === 'show') { el.shown = true; el.typing = ''; }
      if (op === 'clear') { el.guesses = []; el.shown = false; el.typing = ''; }
      if (op === 'newword') { const w = wClean(a.text); if (w.length < 3 || w.length > 10) return { error: 'Use a word of 3 to 10 letters' }; el.word = w; el.guesses = []; el.shown = false; el.typing = ''; }
      return {};
    },
    render(box, el, opts) {
      const st = wState(el), len = Math.max(1, st.word.length), rows = st.max;
      title(box, el, 0.06);
      const kb = el.keyboard !== false;
      const touch = kb && el.touch !== false;
      const canTap = touch && isLive(opts) && G.isOutput && typeof G.input === 'function';
      const availH = el.h * ((el.title ? 0.6 : 0.68) - (kb ? (touch ? 0.08 : 0.04) : -0.12)), gap = el.h * 0.011;
      const T = Math.min((availH - gap * (rows - 1)) / rows, (el.w * 0.7 - gap * (len - 1)) / len);
      const grid = mk('div', `display:grid;grid-template-columns:repeat(${len},${px(T)});grid-auto-rows:${px(T)};gap:${px(gap)};perspective:${px(T * 8)}`, box);
      const tiles = [], rowEls = [];
      for (let r = 0; r < rows; r++) { tiles[r] = []; for (let c = 0; c < len; c++) tiles[r][c] = mk('div', `display:flex;align-items:center;justify-content:center;border-radius:${px(T * 0.1)};border:${px(Math.max(2, T * 0.035))} solid rgba(255,255,255,.16);font:800 ${px(T * 0.58)} ${FONT};color:#fff;background:rgba(255,255,255,.03);transition:background .2s,border-color .2s`, grid); }
      const banner = mk('div', `margin-top:${px(el.h * 0.018)};font:800 ${px(el.h * 0.045)} ${FONT};letter-spacing:.06em;min-height:1.25em;text-align:center`, box);
      const keys = {};
      if (kb) {
        const kwrap = mk('div', `display:flex;flex-direction:column;align-items:center;gap:${px(el.h * (touch ? 0.011 : 0.008))};margin-top:${px(el.h * 0.01)}`, box);
        const K = touch ? Math.min(el.h * 0.06, el.w * 0.045) : Math.min(el.h * 0.042, el.w * 0.032);
        const lines = touch ? ['QWERTYUIOP', 'ASDFGHJKL', '⏎ZXCVBNM⌫'] : ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
        for (const line of lines) {
          const r = mk('div', `display:flex;gap:${px(K * 0.14)}`, kwrap);
          for (const ch of line) {
            const wide = ch === '⏎' || ch === '⌫';
            const k = mk('div', `${wide ? 'width:' + px(K * 1.75) : 'width:' + px(K)};height:${px(K * 1.25)};border-radius:${px(K * 0.16)};display:flex;align-items:center;justify-content:center;font:700 ${px(K * (wide ? 0.42 : 0.5))} ${FONT};background:rgba(255,255,255,.14);transition:background .3s,opacity .3s,transform .08s;user-select:none;-webkit-user-select:none;touch-action:manipulation`, r, ch === '⏎' ? 'ENTER' : ch === '⌫' ? '⌫' : ch);
            if (canTap) {
              k.style.pointerEvents = 'auto';
              const key = ch === '⏎' ? 'enter' : ch === '⌫' ? 'back' : ch;
              k.addEventListener('pointerdown', e => { e.preventDefault(); k.style.transform = 'scale(.92)'; G.input(el.id, 'key', { k: key }); G.sfx('tick', el); });
              ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => k.addEventListener(t, () => { k.style.transform = ''; }));
            }
            if (!wide) keys[ch] = k; else k.style.background = 'rgba(255,255,255,.22)';
          }
        }
      }
      const paintRow = (r, guess, res, active) => tiles[r].forEach((t, c) => { t.textContent = guess[c] || ''; t.style.background = res ? WCOL[res[c]] : 'rgba(255,255,255,.03)'; t.style.borderColor = res ? WCOL[res[c]] : guess[c] ? 'rgba(255,255,255,.6)' : active ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.14)'; });
      const paintKeys = m => {
        const best = {};
        for (const g of m.guesses || []) wordleScore(g, wClean(m.word)).forEach((v, i) => { const k = g[i], rank = { g: 3, y: 2, x: 1 }; if (!best[k] || rank[v] > rank[best[k]]) best[k] = v; });
        for (const k in keys) { const v = best[k]; keys[k].style.background = v ? WCOL[v] : 'rgba(255,255,255,.14)'; keys[k].style.opacity = v === 'x' ? '.45' : '1'; }
      };
      const paintBanner = m => { const s = wState(m); banner.textContent = s.won ? ['Genius!', 'Magnificent!', 'Impressive!', 'Splendid!', 'Great!', 'Phew!', 'Just in time!', 'Got it!'][Math.min(7, s.g.length - 1)] : (s.lost || m.shown) ? s.word : ''; banner.style.color = s.won ? '#7be08f' : '#fff'; };
      let shownTyping = '';
      const paintTyping = (m, animate) => {
        const s = wState(m), r = s.g.length; if (r >= rows || s.won || s.lost || m.shown) { shownTyping = ''; return; }
        const t = (m.typing || '').slice(0, len);
        paintRow(r, t, null, true);
        if (animate && t.length > shownTyping.length && !reduced(m)) { const tile = tiles[r][t.length - 1]; if (tile) anim(tile, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 120 }); }
        shownTyping = t;
      };
      const paintAll = m => { const s = wState(m); for (let r = 0; r < rows; r++) { const g = s.g[r]; paintRow(r, g || '', g ? wordleScore(g, s.word) : null, false); } paintTyping(m, false); paintKeys(m); paintBanner(m); };
      paintAll(el);
      if (animOK(el, opts) && !opts.again) tiles.forEach((row, r) => row.forEach((t, c) => anim(t, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: (r * len + c) * 18, fill: 'backwards', easing: 'cubic-bezier(.2,1.3,.4,1)' })));
      let timers = [];
      return {
        update(m, op, info) {
          if (wState(m).max !== rows || wClean(m.word).length !== len || op === 'newword') return 'rerender';
          if (info && info.shake) { const r = wState(m).g.length; if (r < rows && !reduced(m)) tiles[r].forEach(t => anim(t, [{ transform: 'translateX(0)' }, { transform: `translateX(${px(-T * 0.12)})` }, { transform: `translateX(${px(T * 0.12)})` }, { transform: `translateX(${px(-T * 0.08)})` }, { transform: 'translateX(0)' }], { duration: 380 })); G.sfx('buzz', m); return; }
          if (op === 'type' || (op === 'key' && info && info.typing)) { paintTyping(m, true); return; }
          timers.forEach(clearTimeout); timers = [];
          if (op !== 'guess' && op !== 'key' || !info || info.row === undefined || reduced(m)) { paintAll(m); if (info && info.won) { G.sfx('win', m); cheer(m, opts); } if (op === 'show') G.sfx('ding', m); return; }
          const r = info.row, g = m.guesses[r], res = wordleScore(g, wClean(m.word));
          paintRow(r, g, null, false);
          tiles[r].forEach((t, c) => {
            timers.push(setTimeout(() => {
              anim(t, [{ transform: 'rotateX(0)' }, { transform: 'rotateX(90deg)', offset: 0.5 }, { transform: 'rotateX(0)' }], { duration: 480, easing: 'ease-in-out' });
              timers.push(setTimeout(() => { t.style.background = WCOL[res[c]]; t.style.borderColor = WCOL[res[c]]; }, 240));
              G.sfx(res[c] === 'g' ? 'pop' : res[c] === 'y' ? 'soft' : 'tick', m);
            }, 120 + c * 260));
          });
          const end = 120 + len * 260 + 300;
          timers.push(setTimeout(() => {
            paintKeys(m); paintBanner(m); paintTyping(m, false);
            if (info.won) { tiles[r].forEach((t, c) => anim(t, [{ transform: 'translateY(0)' }, { transform: `translateY(${px(-T * 0.35)})` }, { transform: 'translateY(0)' }], { duration: 420, delay: c * 90, easing: 'ease-out' })); G.sfx('win', m); cheer(m, opts); pop(banner, 1.2); }
            else if (info.lost) { G.sfx('buzz', m); pop(banner, 1.15); }
          }, end));
        },
        destroy() { timers.forEach(clearTimeout); }
      };
    }
  };

  // ---------------- Wheel of Fortune (puzzle board, spinning wheel, teams, vowels, solve) ----------------
  const WOF_ROWS = [12, 14, 14, 12];
  const WOF_COLS = ['#e0457b', '#f5a623', '#3d7bfd', '#1d8a4f', '#9b5de5', '#20b2aa', '#c4322b', '#ff7a45'];
  const VOWELS = 'AEIOU'.split('');
  const wofPuzzle = el => { const list = el.puzzles || []; const raw = list[(+el.idx || 0) % Math.max(1, list.length)] || ''; const p = splitPair(raw); const has = p.length > 1 && p[1]; return { cat: has ? p[0] : '', text: String(has ? p[1] : p[0] || '').toUpperCase().replace(/\s+/g, ' ').trim() }; };
  const wofWedges = el => (el.wedges || []).map(String).map(s => s.trim().toUpperCase()).filter(Boolean).filter(w => !(/BANKRUPT/.test(w) && el.bankrupt === false) && !(/LOSE/.test(w) && el.loseTurn === false));
  const wofKind = w => /BANKRUPT/.test(w) ? 'bankrupt' : /LOSE/.test(w) ? 'lose' : /FREE/.test(w) ? 'free' : 'cash';
  const wofVal = w => wofKind(w) === 'free' ? 500 : (parseInt(String(w).replace(/[^0-9]/g, ''), 10) || 0);
  const wofMoney = (el, n) => (el.currency || '') + Math.round(n || 0).toLocaleString();
  const wofLetters = t => [...new Set(t.replace(/[^A-Z]/g, ''))];
  const wofSolved = el => { const { text } = wofPuzzle(el), g = el.guessed || []; const L = wofLetters(text); return el.solvedBy !== null && el.solvedBy !== undefined || (L.length > 0 && L.every(l => g.includes(l))); };
  // Puzzle onto the classic board: 4 rows (12, 14, 14, 12 tiles), words never split, each line centred
  function wofLayout(text) {
    const words = text.split(' ').filter(Boolean);
    const tryRows = rows => { const out = rows.map(() => []); let r = 0; for (const w of words) { for (;;) { if (r >= rows.length) return null; const cur = out[r].join(' '); if ((cur ? cur.length + 1 : 0) + w.length <= rows[r].cap) { out[r].push(w); break; } r++; } } return out.map((ws, i) => ({ row: rows[i].row, text: ws.join(' ') })); };
    const R = i => ({ row: i, cap: WOF_ROWS[i] });
    for (const set of [[R(1)], [R(1), R(2)], [R(0), R(1), R(2)], [R(1), R(2), R(3)], [R(0), R(1), R(2), R(3)]]) { const f = tryRows(set); if (f) return f.filter(l => l.text); }
    return [{ row: 1, text: text.slice(0, 14) }, { row: 2, text: text.slice(14, 28) }];
  }
  const wofFits = text => { const t = String(text || '').toUpperCase().replace(/\s+/g, ' ').trim(); if (!t) return true; if (t.split(' ').some(w => w.length > 14)) return false; const L = wofLayout(t); return L.map(l => l.text).join(' ').length === t.length; };
  const WOF_PRESETS = [
    { name: 'Classic', currency: '$', wedges: ['2500', '350', '600', '700', '450', 'BANKRUPT', '800', '300', '600', 'LOSE A TURN', '500', '900', 'BANKRUPT', '650', '550', '400'] },
    { name: 'Points', currency: '', wedges: ['100', '200', '300', '400', '500', '600', '700', '800', '900', '1000', 'BANKRUPT', 'LOSE A TURN'] },
    { name: 'Friendly (no Bankrupt)', currency: '', wedges: ['300', '400', '500', '600', '700', '800', '900', '1000', 'FREE PLAY', '500', '600', '700'] }
  ];
  const wofNext = el => { const n = (el.teams || []).length || 1; el.turn = ((+el.turn || 0) + 1) % n; el.phase = 'spin'; el.spun = null; };
  const wof = {
    name: 'Wheel of Fortune', icon: 'wheel', cat: 'Games', bg: '#071a3d', setupFirst: true, accent: ['#3d7bfd', '#f5a623', '#e0457b'],
    desc: 'The TV game show: teams spin the wheel, call consonants, buy vowels and solve the puzzle on a real puzzle board. Every rule can be switched on or off.',
    defaults: () => ({
      title: '', puzzles: ['PHRASE | A PENNY FOR YOUR THOUGHTS', 'PLACE | THE SCHOOL LIBRARY', 'FOOD & DRINK | HOT CHIPS AND GRAVY', 'THING | A BRAND NEW PAIR OF RUNNERS'],
      teams: [{ name: 'Red', color: '#e0457b', score: 0 }, { name: 'Yellow', color: '#f5a623', score: 0 }, { name: 'Blue', color: '#3d7bfd', score: 0 }],
      wedges: ['2500', '350', '600', '700', '450', 'BANKRUPT', '800', '300', '600', 'LOSE A TURN', '500', '900', 'BANKRUPT', '650', '550', '400'],
      currency: '$', vowelCost: 250, spinSeconds: 5,
      showWheel: true, mustSpin: true, buyVowels: true, bankrupt: true, loseTurn: true, autoTurn: true,
      showCategory: true, showUsed: true, showScores: true, sound: true, confetti: true,
      idx: 0, guessed: [], turn: 0, phase: 'spin', spun: null, shown: false, solvedBy: null
    }),
    fields: [
      { key: 'title', label: 'Title (optional)', type: 'text' },
      { key: 'puzzles', label: 'Puzzles (one per line: CATEGORY | PUZZLE)', type: 'list' },
      { key: 'teams', label: 'Teams (one per line, up to 8)', type: 'teams' },
      { key: 'wedges', label: 'Wheel wedges (one per line: an amount, BANKRUPT, LOSE A TURN or FREE PLAY)', type: 'list' },
      { key: 'currency', label: 'Money sign (leave empty for points)', type: 'text' },
      { key: 'vowelCost', label: 'Cost of a vowel', type: 'number' },
      { key: 'spinSeconds', label: 'Spin time (seconds)', type: 'number' },
      { key: 'showWheel', label: 'Show the wheel spinning on screen', type: 'check', def: true },
      { key: 'mustSpin', label: 'Spin before calling a consonant', type: 'check', def: true },
      { key: 'buyVowels', label: 'Teams buy vowels', type: 'check', def: true },
      { key: 'bankrupt', label: 'BANKRUPT wedges', type: 'check', def: true },
      { key: 'loseTurn', label: 'LOSE A TURN wedges', type: 'check', def: true },
      { key: 'autoTurn', label: 'Wrong letter passes to the next team', type: 'check', def: true },
      { key: 'showCategory', label: 'Show the category', type: 'check', def: true },
      { key: 'showUsed', label: 'Show letters already called', type: 'check', def: true },
      { key: 'showScores', label: 'Show team scores', type: 'check', def: true },
      { key: 'sound', label: 'Sounds', type: 'check', def: true },
      { key: 'confetti', label: 'Confetti when solved', type: 'check', def: true }
    ],
    onEdit: el => { el.idx = 0; el.guessed = []; el.phase = 'spin'; el.spun = null; el.shown = false; el.solvedBy = null; el.turn = Math.min(+el.turn || 0, Math.max(0, (el.teams || []).length - 1)); },
    controls: el => {
      const { text, cat } = wofPuzzle(el), g = el.guessed || [], teams = el.teams || [], ti = +el.turn || 0, t = teams[ti] || { name: 'Team' };
      const over = wofSolved(el) || el.shown, needSpin = !!el.mustSpin && el.phase !== 'guess';
      const canCall = !over && !needSpin, cost = +el.vowelCost || 0, buy = el.buyVowels !== false;
      const canVowel = !over && !(el.mustSpin && el.phase === 'guess') && (!buy || (t.score || 0) >= cost);
      const spunTxt = el.spun ? (wofKind(el.spun) === 'cash' ? wofMoney(el, wofVal(el.spun)) : el.spun) : '';
      const consLeft = wofLetters(text).filter(l => !VOWELS.includes(l) && !g.includes(l)).length;
      const status = over ? (el.solvedBy !== null && el.solvedBy !== undefined ? '★ ' + (teams[el.solvedBy] || {}).name + ' solved it! Press Next puzzle.' : 'Puzzle revealed — press Next puzzle.')
        : needSpin ? t.name + '’s turn: spin' + (buy ? ', buy a vowel' : '') + ' or solve'
        : t.name + (spunTxt ? ' spun ' + spunTxt + ':' : ':') + ' pick a consonant';
      return [
        { label: status, color: t.color },
        { buttons: [{ label: 'Spin the wheel', op: 'spin', big: true, primary: needSpin && !over, disabled: over || (el.mustSpin && el.phase === 'guess') }, { label: '✓ Solved', op: 'solve', disabled: over }, { label: '✗ Wrong / pass', op: 'miss', disabled: over }] },
        { label: 'Consonants' + (needSpin && !over ? ' — spin first' : consLeft ? '' : ' — none left'), compact: true, buttons: ALPHA.filter(l => !VOWELS.includes(l)).map(l => ({ label: l, op: 'guess', args: { l }, disabled: !canCall || g.includes(l) })) },
        { label: 'Vowels' + (buy ? ' — ' + wofMoney(el, cost) + ' each' : ''), compact: true, buttons: VOWELS.map(l => ({ label: l, op: 'vowel', args: { l }, disabled: !canVowel || g.includes(l) })) },
        { label: 'Whose turn (tap to change)', compact: true, buttons: teams.map((tm, i) => ({ label: tm.name + ' ' + wofMoney(el, tm.score), op: 'team', args: { i }, primary: i === ti })) },
        { label: t.name + '’s score', value: t.score || 0, set: { op: 'adj', args: { i: ti }, key: 'd' }, buttons: steps('adj', { i: ti }, 'd', [-500, -100, 100, 500]) },
        { label: 'Puzzle ' + ((+el.idx || 0) + 1) + ' of ' + (el.puzzles || []).length + (cat ? ' · ' + cat : '') + ' — answer: ' + text },
        { buttons: [{ label: 'Reveal', op: 'show', disabled: over }, { label: 'Next puzzle ›', op: 'next', primary: over }, { label: 'Reset scores', op: 'scores', confirm: 'Reset every team’s score to 0?' }] }
      ];
    },
    // The editor's setup panel: puzzles and teams as rows, wheel presets, plain on/off rules
    setup(body, el, ui) {
      const { h, snapshot, commit, repaint, check, field } = ui;
      const head = t => body.appendChild(h('div.gs-head', null, t));
      const on = (node, ev, fn) => { node.addEventListener(ev, fn); return node; };
      const save = (key, val) => { snapshot(); el[key] = val; commit(); };
      // Puzzles
      head('Puzzles');
      const rows = (el.puzzles || []).map(r => { const p = splitPair(r); return p.length > 1 && p[1] ? { cat: p[0], text: p[1] } : { cat: '', text: p[0] || '' }; });
      const store = () => save('puzzles', rows.filter(r => r.text.trim()).map(r => (r.cat.trim() ? r.cat.trim().toUpperCase() + ' | ' : '') + r.text.trim().toUpperCase().replace(/\s+/g, ' ')));
      const list = body.appendChild(h('div.gs-list'));
      rows.forEach((r, i) => {
        const cat = h('input.input.gs-cat', { value: r.cat, placeholder: 'Category' });
        const txt = h('input.input.gs-txt', { value: r.text, placeholder: 'The puzzle' });
        const warn = h('div.gs-warn');
        const fits = () => { warn.textContent = wofFits(txt.value) ? '' : 'Too long for the board (4 rows of 12–14 letters) — shorten it'; };
        on(txt, 'input', fits); fits();
        on(cat, 'change', () => { r.cat = cat.value; store(); });
        on(txt, 'change', () => { r.text = txt.value; store(); });
        list.append(h('div.gs-row', null, h('span.gs-n', null, String(i + 1)), cat, txt, on(h('button.wn-x', { title: 'Remove this puzzle' }, '✕'), 'click', () => { rows.splice(i, 1); store(); repaint(); })), warn);
      });
      list.append(on(h('button.btn.small', null, '＋ Add puzzle'), 'click', () => { snapshot(); el.puzzles = [...(el.puzzles || []), 'CATEGORY | NEW PUZZLE']; commit(); repaint(); setTimeout(() => { const all = body.ownerDocument.querySelectorAll('.gs-txt'); const last = all[all.length - 1]; if (last) { last.focus(); last.select(); } }, 30); }));
      // Teams
      head('Teams');
      const tl = body.appendChild(h('div.gs-list'));
      (el.teams || []).forEach((tm, i) => {
        const col = on(h('input.wn-color', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(tm.color || '') ? tm.color : '#3d7bfd' }), 'change', e => { snapshot(); tm.color = e.target.value; commit(); });
        const nm = on(h('input.input', { value: tm.name, placeholder: 'Team name' }), 'change', e => { snapshot(); tm.name = e.target.value.trim() || tm.name; commit(); });
        tl.append(h('div.gs-row', null, col, nm, (el.teams || []).length > 1 ? on(h('button.wn-x', { title: 'Remove this team' }, '✕'), 'click', () => { snapshot(); el.teams.splice(i, 1); commit(); repaint(); }) : null));
      });
      if ((el.teams || []).length < 6) tl.append(on(h('button.btn.small', null, '＋ Add team'), 'click', () => { snapshot(); const n = (el.teams || []).length; el.teams = [...(el.teams || []), { name: 'Team ' + (n + 1), color: WOF_COLS[n % WOF_COLS.length], score: 0 }]; commit(); repaint(); }));
      // Wheel
      head('Wheel');
      const cur = JSON.stringify(el.wedges || []);
      body.appendChild(h('div.gs-presets', null, ...WOF_PRESETS.map(p => on(h('button.btn.small' + (JSON.stringify(p.wedges) === cur ? '.primary' : ''), null, p.name), 'click', () => { snapshot(); el.wedges = p.wedges.slice(); el.currency = p.currency; if (/Friendly/.test(p.name)) el.bankrupt = false; commit(); repaint(); }))));
      const wt = h('textarea.input', { rows: 5 }); wt.value = (el.wedges || []).join('\n');
      on(wt, 'change', () => save('wedges', wt.value.split(/\n+/).map(x => x.trim().toUpperCase()).filter(Boolean)));
      body.appendChild(h('details.gs-more', null, h('summary', null, 'Change the wedges (one per line: an amount, BANKRUPT, LOSE A TURN or FREE PLAY)'), wt));
      const numIn = (label, key, step) => { const i = on(h('input.input.num', { type: 'number', value: el[key] === undefined ? '' : el[key], step: step || 1 }), 'change', e => save(key, +e.target.value || 0)); return field(label, i); };
      const money = on(h('input.input', { value: el.currency || '', placeholder: 'e.g. $ (empty = points)', maxlength: 3 }), 'change', e => save('currency', e.target.value));
      body.appendChild(h('div.gs-grid', null, field('Money sign', money), numIn('Vowel costs', 'vowelCost', 50), numIn('Spin time (sec)', 'spinSeconds')));
      // Rules
      head('Rules');
      for (const f of wof.fields.filter(f => f.type === 'check')) body.appendChild(check(f.label, f.key, f.def));
      if (el.title !== undefined) { head('Title'); const ti = on(h('input.input', { value: el.title || '', placeholder: 'Optional, shown above the board' }), 'change', e => save('title', e.target.value)); body.appendChild(ti); }
    },
    apply(el, op, a) {
      el.guessed = el.guessed || []; el.teams = el.teams || [];
      const { text } = wofPuzzle(el), t = el.teams[+el.turn || 0];
      if (op === 'spin') {
        if (wofSolved(el) || el.shown) return { error: 'Start the next puzzle first' };
        const ws = wofWedges(el); if (!ws.length) return { error: 'Add some wheel wedges in the editor' };
        const w = rnd(ws.length), value = ws[w], kind = wofKind(value);
        const info = { w, value, kind, n: ws.length, turns: 4 + rnd(3), jitter: (Math.random() - 0.5) * 0.6, team: +el.turn || 0 };
        if (kind === 'bankrupt') { if (t) t.score = 0; if (el.autoTurn !== false) wofNext(el); else { el.phase = 'spin'; el.spun = null; } }
        else if (kind === 'lose') { if (el.autoTurn !== false) wofNext(el); else { el.phase = 'spin'; el.spun = null; } }
        else { el.phase = 'guess'; el.spun = value; }
        return info;
      }
      if (op === 'guess' || op === 'vowel') {
        const l = a.l; if (!l || el.guessed.includes(l)) return { error: l + ' has already been called', quiet: true };
        if (op === 'guess' && el.mustSpin && el.phase !== 'guess') return { error: 'Spin the wheel first' };
        if (op === 'vowel' && el.buyVowels !== false) { if ((t ? t.score : 0) < (+el.vowelCost || 0)) return { error: (t ? t.name : 'That team') + ' can’t afford a vowel yet' }; if (t) t.score -= (+el.vowelCost || 0); }
        el.guessed.push(l);
        const n = [...text].filter(c => c === l).length;
        if (op === 'guess' && n && t) t.score += n * (el.spun ? wofVal(el.spun) : 0);
        const free = el.spun && wofKind(el.spun) === 'free';
        if (n) el.phase = el.mustSpin ? 'spin' : 'guess';
        else if (el.autoTurn !== false && !free) wofNext(el);
        if (op === 'guess') el.spun = n || !el.mustSpin ? (el.mustSpin ? null : el.spun) : null;
        const solved = wofSolved(el);
        return { l, n, hit: n > 0, solved };
      }
      if (op === 'solve') { el.solvedBy = +el.turn || 0; el.phase = 'spin'; el.spun = null; return { solved: true, team: el.solvedBy }; }
      if (op === 'miss' || op === 'nextteam') { wofNext(el); return { miss: op === 'miss' }; }
      if (op === 'team') { el.turn = a.i; el.phase = 'spin'; el.spun = null; return {}; }
      if (op === 'adj') { const tm = el.teams[a.i]; if (tm) tm.score = Math.max(0, (tm.score || 0) + a.d); return {}; }
      if (op === 'show') { el.shown = true; return {}; }
      if (op === 'next') { el.idx = ((+el.idx || 0) + 1) % Math.max(1, (el.puzzles || []).length); el.guessed = []; el.phase = 'spin'; el.spun = null; el.shown = false; el.solvedBy = null; wofNext(el); return {}; }
      if (op === 'scores') { el.teams.forEach(tm => tm.score = 0); return {}; }
      return {};
    },
    render(box, el, opts) {
      if (el.title) title(box, el, 0.06);
      const { text, cat } = wofPuzzle(el);
      const lines = wofLayout(text);
      const teams = el.teams || [];
      const W = el.w, H = el.h;
      // ---- the puzzle board ----
      const boardH = H * (el.showScores !== false ? 0.5 : 0.6) * (el.title ? 0.9 : 1);
      const tile = Math.min(W * 0.86 / 14, boardH / 4) * 0.94, gap = tile * 0.07;
      const frame = mk('div', `position:relative;padding:${px(tile * 0.32)};border-radius:${px(tile * 0.35)};background:linear-gradient(180deg,#1a3f8f,#0b2459);box-shadow:0 ${px(tile * 0.3)} ${px(tile)} rgba(0,0,0,.5),inset 0 0 0 ${px(tile * 0.07)} #f5c542,inset 0 0 0 ${px(tile * 0.14)} #0b2459`, box);
      const grid = mk('div', `display:grid;grid-template-columns:repeat(14,${px(tile)});grid-template-rows:repeat(4,${px(tile * 1.18)});gap:${px(gap)}`, frame);
      const cells = [];
      const at = {};
      for (const l of lines) { const cap = WOF_ROWS[l.row], first = l.row === 0 || l.row === 3 ? 1 : 0, start = first + Math.floor((cap - l.text.length) / 2); [...l.text].forEach((ch, i) => { at[l.row + ':' + (start + i)] = ch; }); }
      for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) {
        const exists = !((r === 0 || r === 3) && (c === 0 || c === 13));
        const ch = at[r + ':' + c];
        const d = mk('div', `position:relative;border-radius:${px(tile * 0.08)};${exists ? '' : 'visibility:hidden;'}perspective:${px(tile * 4)}`, grid);
        if (!exists) continue;
        if (!ch || ch === ' ') { d.style.background = 'linear-gradient(180deg,#1f8f63,#136a47)'; d.style.boxShadow = 'inset 0 0 0 ' + px(tile * 0.04) + ' rgba(255,255,255,.12)'; continue; }
        const face = mk('div', `position:absolute;inset:0;border-radius:${px(tile * 0.08)};background:linear-gradient(180deg,#ffffff,#e6e9f0);display:flex;align-items:center;justify-content:center;font:800 ${px(tile * 0.78)} ${FONT};color:#0d1630;box-shadow:inset 0 -${px(tile * 0.06)} 0 rgba(0,0,0,.12);transition:background .25s`, d);
        cells.push({ ch, face, letter: /[A-Z]/.test(ch) });
      }
      // ---- category + called letters ----
      const info = mk('div', `display:flex;align-items:center;gap:${px(W * 0.02)};margin-top:${px(H * 0.03)};min-height:${px(H * 0.06)}`, box);
      const catEl = cat && el.showCategory !== false ? mk('div', `padding:${px(H * 0.012)} ${px(H * 0.04)};border-radius:99px;background:linear-gradient(180deg,#f5c542,#d99a12);color:#2b1a00;font:800 ${px(H * 0.042)} ${FONT};letter-spacing:.08em;text-transform:uppercase;box-shadow:0 8px 24px rgba(0,0,0,.35)`, info, cat) : null;
      const used = el.showUsed !== false ? mk('div', `display:flex;gap:${px(W * 0.003)};flex-wrap:nowrap`, box) : null;
      const usedEls = used ? ALPHA.map(l => mk('div', `width:${px(H * 0.034)};text-align:center;font:800 ${px(H * 0.028)} ${FONT};transition:opacity .3s,color .3s`, used, l)) : [];
      if (used) used.style.marginTop = px(H * 0.015);
      // ---- scores ----
      const scoreRow = el.showScores !== false && teams.length ? mk('div', `display:flex;gap:${px(W * 0.018)};margin-top:${px(H * 0.035)}`, box) : null;
      const chips = scoreRow ? teams.map(tm => { const c = mk('div', `min-width:${px(W * 0.12)};padding:${px(H * 0.014)} ${px(H * 0.03)};border-radius:${px(H * 0.025)};background:${alpha(tm.color || '#3d7bfd', 0.22)};border:${px(H * 0.005)} solid ${alpha(tm.color || '#3d7bfd', 0.55)};text-align:center;transition:transform .4s cubic-bezier(.2,1.3,.4,1),box-shadow .4s,background .4s`, scoreRow); const n = mk('div', `font:700 ${px(H * 0.03)} ${FONT};opacity:.9`, c, tm.name); const v = mk('div', `font:800 ${px(H * 0.055)} ${FONT};font-variant-numeric:tabular-nums`, c, wofMoney(el, tm.score)); return { c, v, tm }; }) : [];
      const spunEl = mk('div', `margin-top:${px(H * 0.02)};font:800 ${px(H * 0.04)} ${FONT};min-height:1.2em;letter-spacing:.04em`, box);
      // ---- the wheel (pops up over the board while spinning) ----
      let wheelLayer = null, wheelImg = null, angle = 0;
      const ws = wofWedges(el);
      const drawWheel = size => {
        const cv = document.createElement('canvas'), dpr = Math.min(2, (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1);
        cv.width = cv.height = Math.round(size * dpr); cv.style.cssText = `width:${px(size)};height:${px(size)};display:block`;
        const c = cv.getContext('2d'), r = size * dpr / 2, n = Math.max(1, ws.length), seg = Math.PI * 2 / n;
        c.translate(r, r);
        ws.forEach((w, i) => {
          const k = wofKind(w), a0 = -Math.PI / 2 + i * seg;
          c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r * 0.97, a0, a0 + seg); c.closePath();
          c.fillStyle = k === 'bankrupt' ? '#111' : k === 'lose' ? '#f2f2f2' : k === 'free' ? '#7fdc5a' : WOF_COLS[i % WOF_COLS.length]; c.fill();
          c.strokeStyle = '#f5c542'; c.lineWidth = r * 0.012; c.stroke();
          c.save(); c.rotate(a0 + seg / 2); c.fillStyle = k === 'lose' ? '#c4322b' : '#fff'; c.textAlign = 'right'; c.textBaseline = 'middle';
          const label = k === 'cash' ? (el.currency || '') + wofVal(w) : w;
          let fs = r * 0.085; c.font = `800 ${fs}px ${FONT}`; while (c.measureText(label).width > r * 0.62 && fs > 6) { fs -= 1; c.font = `800 ${fs}px ${FONT}`; }
          c.fillText(label, r * 0.9, 0); c.restore();
        });
        c.beginPath(); c.arc(0, 0, r * 0.97, 0, Math.PI * 2); c.strokeStyle = '#f5c542'; c.lineWidth = r * 0.04; c.stroke();
        c.beginPath(); c.arc(0, 0, r * 0.12, 0, Math.PI * 2); c.fillStyle = '#f5c542'; c.fill();
        return cv;
      };
      const showWheel = () => {
        if (wheelLayer) return;
        const size = Math.min(H * 0.82, W * 0.6);
        wheelLayer = mk('div', `position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:rgba(3,10,30,.72);opacity:0;transition:opacity .3s`, box.parentElement || box);
        const holder = mk('div', `position:relative;width:${px(size)};height:${px(size)}`, wheelLayer);
        wheelImg = drawWheel(size); wheelImg.style.willChange = 'transform'; wheelImg.style.transform = `rotate(${angle}rad)`; holder.appendChild(wheelImg);
        const ptr = mk('div', `position:absolute;left:50%;top:${px(-size * 0.04)};width:0;height:0;margin-left:${px(-size * 0.035)};border-left:${px(size * 0.035)} solid transparent;border-right:${px(size * 0.035)} solid transparent;border-top:${px(size * 0.08)} solid #fff;filter:drop-shadow(0 4px 8px rgba(0,0,0,.6))`, holder);
        wheelLayer.__ptr = ptr;
        wheelLayer.__label = mk('div', `position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(.6);padding:${px(H * 0.02)} ${px(H * 0.06)};border-radius:${px(H * 0.03)};background:rgba(0,0,0,.82);font:900 ${px(H * 0.09)} ${FONT};white-space:nowrap;opacity:0;transition:opacity .25s,transform .45s cubic-bezier(.2,1.4,.4,1)`, holder);
        requestAnimationFrame(() => { if (wheelLayer) wheelLayer.style.opacity = '1'; });
      };
      const hideWheel = delay => setTimeout(() => { const L = wheelLayer; if (!L) return; L.style.opacity = '0'; wheelLayer = null; setTimeout(() => L.remove(), 350); }, delay || 0);
      let cancelSpin = null, timers = [];
      const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); };
      // ---- paint everything from the current state ----
      const paint = m => {
        const g = m.guessed || [], solved = wofSolved(m), all = solved || m.shown;
        cells.forEach(cl => { const vis = !cl.letter || g.includes(cl.ch) || all; if (vis && !cl.face.textContent) cl.face.textContent = cl.ch; if (!vis) cl.face.textContent = ''; cl.face.style.background = solved && cl.letter ? 'linear-gradient(180deg,#fff6cc,#ffd76a)' : 'linear-gradient(180deg,#ffffff,#e6e9f0)'; });
        usedEls.forEach((u, i) => { const on = g.includes(ALPHA[i]); u.style.opacity = on ? '.25' : '1'; u.style.color = VOWELS.includes(ALPHA[i]) ? '#ffd76a' : '#fff'; u.style.textDecoration = on ? 'line-through' : 'none'; });
        chips.forEach((ch, i) => { const tm = (m.teams || [])[i] || ch.tm, on = i === (+m.turn || 0) && !all; ch.v.textContent = wofMoney(m, tm.score); ch.c.style.transform = on ? 'translateY(-8%) scale(1.06)' : 'none'; ch.c.style.boxShadow = on ? `0 0 0 ${px(H * 0.006)} #fff, 0 12px 40px ${alpha(tm.color || '#3d7bfd', 0.6)}` : 'none'; ch.c.style.background = alpha(tm.color || '#3d7bfd', on ? 0.45 : 0.22); });
        const sp = m.spun; spunEl.textContent = all ? (m.solvedBy !== null && m.solvedBy !== undefined ? '★ ' + ((m.teams || [])[m.solvedBy] || {}).name + ' solved it!' : '') : sp ? (wofKind(sp) === 'cash' ? wofMoney(m, wofVal(sp)) + ' a letter' : wofKind(sp) === 'free' ? 'FREE PLAY' : sp) : '';
        spunEl.style.color = all ? '#ffd76a' : '#fff';
      };
      paint(el);
      if (animOK(el, opts) && !opts.again) cells.forEach((cl, i) => enter(cl.face.parentElement, i * 0.15, 'scale(.6)'));
      // reveal letters one tile at a time: blue flash, then the letter (like the show)
      const reveal = (m, l, done) => {
        const hits = cells.filter(cl => cl.ch === l); if (!hits.length) { done && done(); return; }
        hits.forEach(cl => { cl.face.textContent = ''; });
        hits.forEach((cl, i) => later(() => {
          cl.face.style.background = 'linear-gradient(180deg,#5a9bff,#2f6ce0)'; G.sfx('ding', m);
          later(() => { cl.face.textContent = cl.ch; cl.face.style.background = 'linear-gradient(180deg,#ffffff,#e6e9f0)'; if (!reduced(m)) anim(cl.face, [{ transform: 'rotateY(90deg)' }, { transform: 'rotateY(0)' }], { duration: 380, easing: 'cubic-bezier(.3,1.4,.4,1)' }); if (i === hits.length - 1) done && done(); }, reduced(m) ? 0 : 450);
        }, reduced(m) ? 0 : i * 700));
      };
      return {
        update(m, op, inf) {
          if (op === 'next') return 'rerender';
          if (op === 'spin' && inf && inf.w !== undefined) {
            const n = inf.n || ws.length || 1, seg = Math.PI * 2 / n;
            const showValue = () => { const lab = wheelLayer && wheelLayer.__label; const txt = inf.kind === 'cash' ? wofMoney(m, wofVal(inf.value)) : inf.value; if (lab) { lab.textContent = txt; lab.style.color = inf.kind === 'bankrupt' ? '#ff5a5f' : inf.kind === 'lose' ? '#ffb4b4' : '#ffd76a'; lab.style.opacity = '1'; lab.style.transform = 'translate(-50%,-50%) scale(1)'; } G.sfx(inf.kind === 'bankrupt' ? 'boom' : inf.kind === 'lose' ? 'buzz' : 'win', m); paint(m); if (inf.kind === 'bankrupt' && chips[inf.team] && !reduced(m)) shake(chips[inf.team].c); hideWheel(1600); };
            if (m.showWheel === false || reduced(m)) { paint(m); spunEl.textContent = inf.kind === 'cash' ? wofMoney(m, wofVal(inf.value)) + ' a letter' : inf.value; if (!reduced(m)) pop(spunEl, 1.3); G.sfx(inf.kind === 'bankrupt' ? 'boom' : inf.kind === 'lose' ? 'buzz' : 'ding', m); return; }
            showWheel();
            const target = -(inf.w + 0.5) * seg + (inf.jitter || 0) * seg;
            const base = angle - ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const end = base + inf.turns * Math.PI * 2 + ((target % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const start = angle; let lastSeg = Math.floor(start / seg);
            if (cancelSpin) cancelSpin();
            cancelSpin = tween((+m.spinSeconds || 5) * 1000, k => { angle = start + (end - start) * k; if (wheelImg) wheelImg.style.transform = `rotate(${angle}rad)`; const sgi = Math.floor(angle / seg); if (sgi !== lastSeg) { lastSeg = sgi; G.sfx('tick', m); if (wheelLayer && wheelLayer.__ptr) anim(wheelLayer.__ptr, [{ transform: 'rotate(0)' }, { transform: 'rotate(-14deg)' }, { transform: 'rotate(0)' }], { duration: 120 }); } }, () => { cancelSpin = null; showValue(); }, ease.out4);
            return;
          }
          if ((op === 'guess' || op === 'vowel') && inf && inf.l) {
            if (inf.hit) reveal(m, inf.l, () => { paint(m); if (inf.solved) { G.sfx('win', m); cheer(m, opts); } });
            else { G.sfx('buzz', m); paint(m); if (!reduced(m)) shake(frame); }
            if (inf.hit) usedEls.forEach((u, i) => { if (ALPHA[i] === inf.l) u.style.opacity = '.25'; });
            chips.forEach((ch, i) => { const tm = (m.teams || [])[i]; if (tm) ch.v.textContent = wofMoney(m, tm.score); });
            return;
          }
          if (op === 'solve') {
            const hidden = cells.filter(cl => cl.letter && !cl.face.textContent);
            hidden.forEach((cl, i) => later(() => { cl.face.textContent = cl.ch; if (!reduced(m)) anim(cl.face, [{ transform: 'rotateY(90deg)' }, { transform: 'rotateY(0)' }], { duration: 320 }); }, reduced(m) ? 0 : i * 60));
            later(() => { paint(m); G.sfx('win', m); cheer(m, opts); if (chips[inf.team] && !reduced(m)) pop(chips[inf.team].c, 1.15, 600); }, reduced(m) ? 0 : hidden.length * 60 + 200);
            return;
          }
          if (op === 'miss') { G.sfx('buzz', m); if (!reduced(m)) shake(frame); }
          paint(m);
        },
        destroy() { if (cancelSpin) cancelSpin(); timers.forEach(clearTimeout); if (wheelLayer) wheelLayer.remove(); }
      };
    }
  };

  G.TYPES = { wof, scoreboard, dice, coin, number, letter, quiz, teams, bingo, noise, scramble, countdown, traffic, wordguess, ttt, hilo, rps, poll, daysuntil, mystery, prompts, wyr, wordle, celebrate };
  // Build the element for a new game slide.
  G.newElement = (type, id) => Object.assign({ id, kind: 'game', game: type, x: 0, y: 0, w: 1920, h: 1080 }, G.TYPES[type].defaults());
  // Draw a game element into its box. Returns a controller (update/destroy) for live use.
  G.render = (box, el, opts) => {
    const t = G.TYPES[el.game]; if (!t) { box.textContent = 'Unknown game'; return null; }
    opts = opts || {};
    box.style.overflow = 'hidden';
    backdrop(box, el, opts, t.accent);
    const innerCss = `position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:${FONT};color:#fff`;
    const inner = mk('div', innerCss, box);
    let cur = t.render(inner, el, opts) || {};
    return {
      update(n, op, info) {
        const r = cur.update ? cur.update(n, op, info || {}) : 'rerender';
        if (r === 'rerender') {
          try { cur.destroy && cur.destroy(); } catch (e) {}
          inner.innerHTML = ''; inner.style.cssText = innerCss;
          cur = t.render(inner, n, Object.assign({}, opts, { again: true, op, info })) || {};
        }
      },
      destroy() { try { cur.destroy && cur.destroy(); } catch (e) {} }
    };
  };
  root.BPGames = G;
})(typeof window !== 'undefined' ? window : globalThis);
