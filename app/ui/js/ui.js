// Small UI helpers: element builder, modals, toasts, context menus, inline prompts.
(function () {
  function h(tag, attrs, ...kids) {
    const [t0, ...cls] = tag.split('.');
    const [t, id] = t0.split('#');
    const el = document.createElement(t || 'div');
    if (id) el.id = id;
    if (cls.length) el.className = cls.join(' ');
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style' && typeof v === 'object') { for (const sk in v) { if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]); else el.style[sk] = v[sk]; } }
      else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    return el;
  }
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

  let toastTimer;
  function toast(msg, kind, action) {
    let t = $('#toast');
    if (!t) { t = h('div#toast'); document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show ' + (kind || '');
    // Optional action button, e.g. toast('Removed 3 items', '', { label: 'Undo', fn: History.doUndo })
    if (action && action.label) { const b = h('button.toast-act', { onclick: () => { t.className = ''; action.fn(); } }, action.label); t.append(' ', b); }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, kind === 'error' ? 6000 : action ? 5000 : 2600);
  }

  // Smoothness helpers.
  // coalesce(fn): many calls in one moment -> one call (the list/grid redraws listen to several events).
  function coalesce(fn) {
    let queued = false;
    const run = () => { queued = false; fn(); };
    const wrapped = () => { if (queued) return; queued = true; queueMicrotask(() => { if (queued) run(); }); };
    wrapped.now = () => { queued = false; fn(); };
    wrapped.cancel = () => { queued = false; };
    return wrapped;
  }
  // keepScroll(el, fn): redraw a list without it jumping back to the top.
  function keepScroll(el, fn) { const t = el ? el.scrollTop : 0, l = el ? el.scrollLeft : 0; fn(); if (el) { el.scrollTop = t; el.scrollLeft = l; } }

  // Progress bar shown for as long as a job runs (imports). Several jobs stack.
  //   const p = progress('Importing'); p.set(0.4, '3 of 7', 'Sermon.pptx · Slide 4 of 20'); p.done('Added 7 items');
  function progress(title) {
    let wrap = $('#progressStack'); if (!wrap) { wrap = h('div#progressStack'); document.body.appendChild(wrap); }
    const pct = h('span.pg-pct', null, ''), count = h('span.pg-count', null, ''), sub = h('div.pg-sub', null, '\u00a0'), fill = h('div.pg-fill');
    const el = h('div.pg', { role: 'progressbar', 'aria-label': title }, h('div.pg-top', null, h('strong.pg-title', null, title), count, h('span.grow'), pct), sub, h('div.pg-bar', null, fill));
    wrap.appendChild(el); requestAnimationFrame(() => el.classList.add('show'));
    let cur = 0, finished = false, stall;
    const api = {
      set(frac, countText, subText) {
        if (finished) return;
        frac = Math.max(cur, Math.min(1, +frac || 0)); cur = frac;     // never goes backwards
        fill.style.width = (frac * 100).toFixed(1) + '%'; pct.textContent = Math.floor(frac * 100) + '%';
        el.setAttribute('aria-valuenow', Math.round(frac * 100));
        if (countText !== undefined) count.textContent = countText;
        if (subText !== undefined) sub.textContent = subText || '\u00a0';
        // No news for a while (e.g. PowerPoint opening a big file): show it's still working
        el.classList.remove('busy'); clearTimeout(stall); stall = setTimeout(() => el.classList.add('busy'), 1500);
      },
      done(msg, kind) {
        if (finished) return; finished = true; clearTimeout(stall);
        el.classList.remove('busy'); fill.style.width = '100%'; pct.textContent = kind === 'error' ? '' : '100%';
        el.classList.add(kind === 'error' ? 'failed' : 'finished');
        if (msg) sub.textContent = msg;
        setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, kind === 'error' ? 4000 : 1400);
      }
    };
    api.set(0);
    return api;
  }

  // Modal: returns { el, close }. content may be a Node or function(body, close).
  const stack = [];
  // While a phone/iPad command runs, nothing may pop up on the PC (students may be using it).
  // Dialogs are skipped: questions answer themselves (the phone already confirmed), windows don't open.
  let quiet = 0;
  async function quietly(fn) { quiet++; try { return await fn(); } finally { quiet--; } }
  function modal(title, content, opts = {}) {
    if (quiet) { const dummy = h('div'); const api = { el: dummy, body: dummy, foot: dummy, close() {} }; setTimeout(() => { if (opts.onClose) opts.onClose(undefined); }); return api; }
    const back = h('div.modal-back');
    const box = h('div.modal' + (opts.wide ? '.wide' : '') + (opts.full ? '.full' : ''));
    if (opts.width) box.style.width = 'min(' + opts.width + 'px, calc(100vw - 32px))';
    const head = h('div.modal-head', null, h('div.modal-title', null, title), h('button.icon-btn', { title: 'Close (Esc)', 'aria-label': 'Close', onclick: () => close() }, UI.icon('x', 16)));
    const body = h('div.modal-body');
    const foot = h('div.modal-foot');
    box.append(head, body);
    if (opts.buttons) { for (const b of opts.buttons) foot.appendChild(h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), { onclick: () => b.onClick(close) }, b.label)); box.appendChild(foot); }
    back.appendChild(box);
    back.addEventListener('mousedown', e => { if (e.target === back && !opts.sticky) close(); });
    document.body.appendChild(back);
    const api = { el: box, body, foot, close };
    function close(v) { back.remove(); const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1); if (opts.onClose) opts.onClose(v); }
    stack.push(api);
    if (typeof content === 'function') content(body, close, api); else if (content) body.appendChild(content);
    setTimeout(() => { const f = box.querySelector('[autofocus], input, textarea, select'); if (f && !opts.noFocus) f.focus(); }, 30);
    return api;
  }
  function closeTopModal() { const m = stack[stack.length - 1]; if (m) { m.close(); return true; } return false; }
  function modalOpen() { return stack.length > 0; }

  function ask(title, value, opts = {}) {
    return new Promise(resolve => {
      let input;
      const m = modal(title, body => {
        if (opts.message) body.appendChild(h('p.muted', null, opts.message));
        input = opts.multiline ? h('textarea.input', { rows: opts.rows || 8, placeholder: opts.placeholder || '' }) : h('input.input', { type: 'text', placeholder: opts.placeholder || '' });
        input.value = value || '';
        input.addEventListener('keydown', e => { if (e.key === 'Enter' && (!opts.multiline || e.ctrlKey)) { e.preventDefault(); done(input.value); } });
        body.appendChild(input);
      }, { buttons: [{ label: 'Cancel', onClick: c => c(null) }, { label: opts.ok || 'OK', primary: true, onClick: () => done(input.value) }], onClose: v => resolve(v === undefined ? null : v) });
      function done(v) { m.close(v); }
    });
  }
  function confirmBox(title, message, okLabel, danger) {
    if (quiet) return Promise.resolve(true);
    return new Promise(resolve => {
      modal(title, h('p', null, message), { buttons: [{ label: 'Cancel', onClick: c => c(false) }, { label: okLabel || 'OK', primary: !danger, danger, onClick: c => c(true) }], onClose: v => resolve(!!v) });
    });
  }

  // Context menu: items [{label, onClick, danger, sub:[...], disabled, sep}]
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  // Menus look the same everywhere: every row has an icon column (so labels line up), and common actions
  // get their usual icon even when the code that built the menu didn't name one.
  const AUTO_ICON = [
    [/^clear$/i, 'x'], [/^next( preview size)?$/i, 'skipNext'], [/^notes/i, 'note'], [/^playing$/i, 'play'], [/^live tools/i, 'wheel'], [/preview size|text size|size$/i, 'type'],
    // What a "New…" item makes
    [/^files?\b|^import files|powerpoint|\bpdf\b/i, 'file'], [/songselect|^song\b|lyrics/i, 'music'], [/^background/i, 'images'], [/bible/i, 'book'],
    [/^blank slides?|^new slides?|presentation/i, 'slides'], [/^section header|heading/i, 'heading'], [/^separator|line break/i, 'separator'],
    [/countdown/i, 'timer'], [/^website|web page/i, 'globe'], [/^app or window|window \(live\)/i, 'window'], [/camera|capture card/i, 'camera'],
    [/^plugins?\b|add-?ons?/i, 'puzzle'], [/photo|picture|image/i, 'image'], [/video|movie/i, 'film'], [/music|audio|sound|song/i, 'music'],
    [/playlist/i, 'slides'], [/workspace/i, 'home'], [/theme|style/i, 'palette'], [/wheel|spinner/i, 'wheel'], [/clock/i, 'clock'], [/stopwatch/i, 'stopwatch'], [/ticker/i, 'ticker'],
    [/print/i, 'download'], [/email|e-mail|invite/i, 'mail'], [/phone|remote/i, 'phone'], [/screen|output|display/i, 'monitor'], [/text\b|words/i, 'type'],
    [/^(move|bring|send|shift)\b.*\b(up|top|forward|front|earlier)\b|^(to front|forward|up)$/i, 'arrowUp'], [/^(move|bring|send|shift)\b.*\b(down|bottom|backward|back|later)\b|^(to back|backward|down)$/i, 'arrowDown'],
    [/loop/i, 'loop'], [/divider/i, 'minus'], [/^link\b/i, 'link'], [/^(make|turn into|convert)/i, 'sparkle'], [/options|playback|^set up|^setup/i, 'sliders'], [/^save\b|^keep\b/i, 'save'], [/^(pin|unpin)\b/i, 'check'], [/^show (only )?(on|in) /i, 'eye'],
    [/^cut\b/i, 'cut'], [/^copy .*linked|^copy linked/i, 'link'], [/^copy\b/i, 'copy'], [/^paste\b/i, 'paste'], [/^duplicate\b/i, 'duplicate'],
    [/^(delete|remove|empty|clear the bin)\b/i, 'trash'], [/^(rename|edit|change text)\b/i, 'pencil'], [/^(add|new|insert)\b/i, 'plus'],
    [/^move to folder|^move into/i, 'folder'], [/^move\b/i, 'move'], [/^show in file explorer|^open (the )?folder|^open in file explorer/i, 'folderOpen'],
    [/^go live|^play\b|^show\b(?! in)/i, 'play'], [/^transition/i, 'sparkle'], [/^(lock|unlock)/i, 'lock'], [/^share\b|^manage access/i, 'share'],
    [/^(download|export|save as|save a copy)/i, 'download'], [/^(import|upload|choose file)/i, 'upload'], [/^(colour|color)/i, 'palette'], [/^note|^notes/i, 'note'],
    [/^undo\b|^restore\b|^put back/i, 'undo'], [/^(refresh|reload|check now|sync now|re-?download)/i, 'refresh'], [/^settings|^options|^properties/i, 'settings'],
    [/^help\b|^how\b/i, 'help'], [/^search|^find\b/i, 'search'], [/^open\b/i, 'external'], [/^(collapse|expand)/i, 'chev'], [/^clear selection|^close\b|^stop\b/i, 'x'],
    [/^(auto-?advance|timer)/i, 'timer'], [/^group|^layers?\b|^bring|^send (to )?back|^to (front|back)/i, 'layers'], [/^(select all|pick all)/i, 'check'], [/^unlink/i, 'link']
  ];
  const autoIcon = label => { for (const [re, ic] of AUTO_ICON) if (re.test(String(label || ''))) return ic; return null; };
  // Long menus are put in the same order everywhere so things are easy to find:
  // do it (go live, edit, add) · clipboard · organise · how it looks/plays · other · remove
  const GROUPS = [
    [/^(go live|play\b(?!back)|show\b(?! in)|open|edit|rename|add to playlist|spin|pick)/i],
    [/^(cut|copy|paste|duplicate)/i],
    [/^(new |import|add heading|add (a )?(heading|divider)|insert|add text)/i],
    [/^(move|send|bring|save to library|save as|share|show in file explorer|lock|unlock|collapse|expand|link to|make it)/i],
    [/^(transition|colour|color|playback|media options|note|loop|stop looping|auto-?advance|volume|fit|size|theme|style)/i],
    [/./],
  ];
  const noDots = l => typeof l === 'string' ? l.replace(/\s*(…|\.\.\.)\s*$/, '') : l;   // menus never trail “…”
  const groupOf = it => it.danger ? 9 : (it.group != null ? it.group : GROUPS.findIndex(([re]) => re.test(String(it.label || ''))));
  function tidy(items) {
    const list = items.filter(Boolean);
    if (list.length < 7 || list.some(it => it.swatch || it.swatchBg || it.keepOrder) || list.filter(it => it.checked !== undefined).length > 2) return list;
    const heads = [], rest = [];
    for (const it of list) { if (it.sep) continue; if (it.disabled && !it.onClick && !it.sub && !rest.length) heads.push(it); else rest.push(it); }
    const by = new Map();
    rest.forEach((it, i) => { const g = groupOf(it); if (!by.has(g)) by.set(g, []); by.get(g).push(it); });
    const out = heads.slice();
    for (const g of [...by.keys()].sort((a, b) => a - b)) { if (out.length && !out[out.length - 1].sep) out.push({ sep: true }); out.push(...by.get(g)); }
    return out;
  }
  function menu(x, y, items) {
    closeMenu();
    items = tidy(items);
    menuEl = h('div.ctx');
    const build = (list, parent) => {
      for (const it of list) {
        if (!it) continue;
        if (it.sep) { parent.appendChild(h('div.ctx-sep')); continue; }
        const ic = (it.swatch || it.swatchBg) ? null : (it.icon || (it.disabled && !it.onClick && !it.sub ? null : it.checked !== undefined ? autoIcon(it.label) : (autoIcon(it.label) || 'dot')));   // pick-one / tick lists stay plain
        const row = h('div.ctx-item' + (it.danger ? '.danger' : '') + (it.disabled ? '.disabled' : '') + (it.disabled && !it.onClick && !it.sub ? '.heading' : ''), null, (it.swatch || it.swatchBg) ? h('span.ctx-ico', null, h('span.ctx-swatch' + (it.swatchRound ? '.round' : ''), { style: { background: it.swatchBg || it.swatch } }, it.swatchImg ? h('img', { src: it.swatchImg }) : (it.swatchText || ''))) : h('span.ctx-ico', null, ic && UI.icon ? UI.icon(ic, 14) : null), h('span.ctx-label', null, noDots(it.label)), it.checked ? h('span.ctx-check', null, '✓') : null, it.hint ? h('span.ctx-hint', null, it.hint) : null, it.sub ? h('span.ctx-hint', null, '›') : null);
        if (it.sub) {
          const sub = h('div.ctx.sub'); build(it.sub, sub); row.appendChild(sub);
          // Open to the left / move up when there's no room (menus near the screen edge)
          // Stays open for a moment when the mouse cuts across other items on its way into it
          let shut;
          row.addEventListener('mouseenter', () => { clearTimeout(shut); parent.querySelectorAll(':scope > .ctx-item.open').forEach(x => x !== row && x.classList.remove('open')); row.classList.add('open'); });
          row.addEventListener('mouseleave', () => { shut = setTimeout(() => row.classList.remove('open'), 350); });
          sub.addEventListener('mouseenter', () => clearTimeout(shut));
          row.addEventListener('mouseenter', () => requestAnimationFrame(() => {
            sub.classList.remove('flip'); sub.style.top = '';
            const r = sub.getBoundingClientRect();
            if (r.right > innerWidth - 4) sub.classList.add('flip');
            if (r.bottom > innerHeight - 4) sub.style.top = Math.min(-5, innerHeight - 4 - r.bottom - 5) + 'px';
          }));
        } else if (!it.disabled) row.addEventListener('click', e => { e.stopPropagation(); closeMenu(); it.onClick && it.onClick(e); });
        parent.appendChild(row);
      }
    };
    build(items, menuEl);
    // Type to find: start typing while a menu is open to narrow it down (searches inside sub-menus too)
    const all = []; (function walk(list, path) { for (const it of list) { if (!it || it.sep) continue; if (it.sub) walk(it.sub, path.concat(it.label)); else if (it.onClick && !it.disabled) all.push({ it, path }); } })(items, []);
    if (all.length >= 6) {
      const find = h('div.ctx-find', null, UI.icon ? UI.icon('search', 13) : null, h('span', null, 'Type to find…'));
      menuEl.insertBefore(find, menuEl.firstChild);
      let q = '', results = null, hi = 0;
      const show = () => {
        if (results) results.remove();
        find.lastChild.textContent = q || 'Type to find…'; find.classList.toggle('on', !!q);
        [...menuEl.children].forEach(c => { if (c !== find) c.style.display = q ? 'none' : ''; });
        if (!q) { results = null; return; }
        const t = q.toLowerCase();
        const hits = all.filter(a => (a.path.join(' ') + ' ' + a.it.label).toLowerCase().includes(t)).slice(0, 12);
        results = h('div.ctx-results');
        if (!hits.length) results.appendChild(h('div.ctx-item.heading', null, h('span.ctx-label', null, 'Nothing matches “' + q + '”')));
        hits.forEach((a, i) => { const r = h('div.ctx-item' + (i === hi ? '.kb' : '') + (a.it.danger ? '.danger' : ''), null, h('span.ctx-ico', null, (a.it.icon || autoIcon(a.it.label)) && UI.icon ? UI.icon(a.it.icon || autoIcon(a.it.label), 14) : null), h('span.ctx-label', null, (a.path.length ? a.path.join(' › ') + ' › ' : '') + noDots(a.it.label))); r.addEventListener('click', e => { e.stopPropagation(); closeMenu(); a.it.onClick(e); }); results.appendChild(r); });
        results._hits = hits; menuEl.appendChild(results);
      };
      menuEl._key = e => {
        if (e.key === 'Escape') { if (q) { q = ''; hi = 0; show(); } else closeMenu(); e.preventDefault(); return; }
        if (e.key === 'Backspace') { q = q.slice(0, -1); hi = 0; show(); e.preventDefault(); return; }
        if (q && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { const n = results && results._hits ? results._hits.length : 0; if (n) { hi = (hi + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; show(); } e.preventDefault(); return; }
        if (q && e.key === 'Enter' && results && results._hits && results._hits[hi]) { const a = results._hits[hi]; closeMenu(); a.it.onClick(); e.preventDefault(); return; }
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { q += e.key; hi = 0; show(); e.preventDefault(); e.stopPropagation(); }
      };
    }
    document.body.appendChild(menuEl);
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    menuEl.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  }
  document.addEventListener('mousedown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
  window.addEventListener('keydown', e => { if (menuEl && menuEl._key && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) { menuEl._key(e); if (e.defaultPrevented) e.stopImmediatePropagation(); } }, true);
  window.addEventListener('blur', closeMenu);

  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function field(label, input, hint) { return h('label.field', null, h('span.field-label', null, label), input, hint ? h('span.field-hint', null, hint) : null); }
  function select(options, value, onChange) {
    const s = h('select.input', { onchange: () => onChange && onChange(s.value) });
    for (const o of options) { const [v, l] = Array.isArray(o) ? o : [o, o]; s.appendChild(h('option', { value: v, selected: String(v) === String(value) }, l)); }
    return s;
  }
  function seg(options, value, onChange) {
    const wrap = h('div.seg');
    for (const [v, l] of options) {
      const b = h('button' + (v === value ? '.on' : ''), { type: 'button', onclick: () => { $$('button', wrap).forEach(x => x.classList.remove('on')); b.classList.add('on'); onChange(v); } }, l);
      wrap.appendChild(b);
    }
    return wrap;
  }
  function fmtTime(s) { if (!isFinite(s)) return '0:00'; s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  // Colour picker menu: swatches with friendly names (no hex codes), plus a custom colour.
  const NAMED = [['#4c7dff', 'Blue'], ['#1d8a4f', 'Green'], ['#20b2aa', 'Teal'], ['#9b5de5', 'Purple'], ['#e0457b', 'Pink'], ['#c4322b', 'Red'], ['#f5a623', 'Orange'], ['#6c7a89', 'Grey']];
  function colourItems(current, apply, opts = {}) {
    const items = NAMED.map(([c, n]) => ({ label: n, swatch: opts.logo ? '' : c, swatchImg: opts.logo, swatchBg: c, swatchText: opts.logo ? '' : (opts.letter || ''), swatchRound: !!opts.round, checked: (current || '').toLowerCase() === c, onClick: () => apply(c) }));
    items.push({ sep: true }, { label: 'Custom colour…', onClick: () => { const inp = h('input', { type: 'color', value: current || '#4c7dff' }); inp.style.cssText = 'position:fixed;opacity:0;pointer-events:none'; document.body.appendChild(inp); inp.addEventListener('change', () => { apply(inp.value); inp.remove(); }); inp.addEventListener('blur', () => setTimeout(() => inp.remove(), 300)); inp.click(); } });
    return items;
  }
  // Auto-correct a short name (headings): fixes clear typos using the spell checker's first suggestion.
  // Leaves alone words in CAPITALS, words with numbers, and anything where the fix would change it a lot (names like Beecroft).
  function lev(a, b) { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1) - (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? 1 : 0)); return d[m][n]; }
  function autocorrect(text) {
    const sp = window.bp && bp.spell; if (!sp || !text) return { text, changes: [] };
    const changes = [];
    const out = String(text).replace(/[A-Za-z][A-Za-z’']*/g, (w, at, all) => {
      if (w.length < 3 || w === w.toUpperCase() || !sp.wrong(w)) return w;
      if (/\b(mr|mrs|ms|miss|dr|rev|fr|pastor|bishop|canon|sr|br)\.?\s+$/i.test(all.slice(0, at))) return w;   // a person's name
      const s = (sp.suggest(w) || [])[0]; if (!s || /\s/.test(s)) return w;
      if (s[0].toLowerCase() !== w[0].toLowerCase() || lev(w.toLowerCase(), s.toLowerCase()) > (w.length > 6 ? 2 : 1)) return w;
      const fixed = w[0] === w[0].toUpperCase() ? s[0].toUpperCase() + s.slice(1) : s;
      if (fixed !== w) changes.push({ from: w, to: fixed });
      return fixed;
    });
    return { text: out, changes };
  }
  // Correct, then say what changed with an Undo that also teaches the spell checker the original word
  function corrected(text, apply) {
    const r = autocorrect(text);
    apply(r.text);
    if (r.changes.length) toast('Corrected ' + r.changes.map(c => '“' + c.from + '” → “' + c.to + '”').join(', '), '', { label: 'Undo', fn: () => { r.changes.forEach(c => bp.call('spell:learn', c.from).catch(() => {})); apply(text); } });
    return r.text;
  }
  window.UI = { autocorrect, corrected, h, $, $$, colourItems, toast, progress, coalesce, keepScroll, modal, closeTopModal, modalOpen, ask, confirmBox, quietly, isQuiet: () => quiet > 0, menu, closeMenu, debounce, esc, field, select, seg, fmtTime };
})();
