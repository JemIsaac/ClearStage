// Slide renderer shared by the operator (thumbnails, editor, preview), output window and phone remote.
// Draws a 1920x1080 stage and scales it to whatever box it sits in.
(function (root) {
  const W = 1920, H = 1080;
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(entries => {
    for (const en of entries) { const st = en.target.__stage; if (st) scaleStage(en.target, st); }
  }) : null;

  function scaleStage(box, stage) {
    const bw = box.clientWidth, bh = box.clientHeight;
    if (!bw || !bh) return;
    const s = Math.min(bw / W, bh / H);
    stage.style.transform = `translate(${(bw - W * s) / 2}px, ${(bh - H * s) / 2}px) scale(${s})`;
    if (stage.__fit) stage.__fit();
  }

  function css(el, o) { for (const k in o) el.style[k] = o[k]; return el; }
  function mk(tag, cls, parent) { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  // Thumbnails of videos: grab one still frame per video and show it as a picture.
  // A <video> in a thumbnail blanks for a moment every time the grid redraws or moves it; a picture doesn't.
  const stills = new Map();
  function stillVideo(parent, url, t, style) {
    const key = url + '#' + t;
    const asImg = src => { const i = mk('img', null, null); i.src = src; i.draggable = false; css(i, style); return i; };
    if (stills.has(key)) { const i = asImg(stills.get(key)); parent.appendChild(i); return i; }
    const v = mk('video', null, parent); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url + '#t=' + t; css(v, style);
    const grab = () => {
      if (!v.videoWidth) return;
      try {
        const w = Math.min(640, v.videoWidth), c = document.createElement('canvas');
        c.width = w; c.height = Math.round(w * v.videoHeight / v.videoWidth);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        const src = c.toDataURL('image/jpeg', .82);
        stills.set(key, src); if (stills.size > 300) stills.delete(stills.keys().next().value);
        const i = asImg(src); if (v.__look) css(i, v.__look); i.onload = () => { if (v.parentNode) v.replaceWith(i); v.removeAttribute('src'); v.load(); };
      } catch (e) { /* can't read this video's pixels: keep the video */ }
    };
    v.addEventListener('seeked', grab, { once: true });
    v.addEventListener('loadeddata', () => { if (Math.abs(v.currentTime - t) < .25 || v.duration < t) grab(); }, { once: true });
    return v;
  }
  const fitMap = { fit: 'contain', fill: 'cover', stretch: 'fill' };

  function fmtTime(sec) {
    const neg = sec < 0; sec = Math.abs(Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    const str = (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
    return (neg ? '−' : '') + str;
  }
  function timerRemaining(el, startedAt, now) {
    now = now || Date.now();
    if (el.mode === 'totime') {
      const [hh, mm] = String(el.value || '09:00').split(':').map(Number);
      const t = new Date(); t.setHours(hh || 0, mm || 0, 0, 0);
      return (t.getTime() - now) / 1000;
    }
    if (el.mode === 'stopwatch') return startedAt ? (now - startedAt) / 1000 : 0;
    const total = +el.value || 0;
    return startedAt ? total - (now - startedAt) / 1000 : total;
  }

  const WHEEL_COLORS = ['#2a4fd6', '#e0457b', '#f5a623', '#1d8a4f', '#9b5de5', '#20b2aa', '#e05d2a', '#3d7bfd', '#c4322b', '#6c7a89'];
  // ---- Wheel spinner: drawn on a canvas at the real screen resolution (crisp on any display) ----
  function hexRgb(c) { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return [80, 100, 200]; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  function mix(c, t, k) { const a = hexRgb(c), b = t === 'w' ? [255, 255, 255] : [0, 0, 0]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`; }
  function lum(c) { const [r, g, b] = hexRgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  function wheelLayout(w, h, el) {
    const titleH = el.title ? h * 0.12 : 0;
    const r = Math.min(w * 0.45, (h - titleH - h * 0.07) / 2);
    return { r, cx: w / 2, cy: titleH + (h - titleH) / 2 + h * 0.01, titleH };
  }
  const faceCache = new WeakMap(), layerCache = new WeakMap();
  const newCanvas = (w, h) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  // The spinning part: segments, labels, rim and pegs (drawn once, then just rotated each frame).
  function wheelFace(el, r, entries, highlight) {
    const key = [Math.round(r), entries.join('\u0001'), (el.colors || []).join(), JSON.stringify(el.segColors || {}), highlight === undefined ? '' : highlight].join('|');
    const c0 = faceCache.get(el);
    if (c0 && c0.key === key) return c0.canvas;
    const rimW = r * 0.045;
    const size = Math.ceil((r + rimW) * 2 + 4);
    const cv = newCanvas(size, size);
    const ctx = cv.getContext('2d');
    const cx = size / 2, cy = size / 2;
    const n = entries.length, seg = Math.PI * 2 / n;
    const colors = el.colors && el.colors.length ? el.colors : WHEEL_COLORS;
    for (let i = 0; i < n; i++) {
      const a0 = i * seg - Math.PI / 2, col = (el.segColors && el.segColors[entries[i]]) || colors[i % colors.length];   // a colour picked for this name wins
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a0 + seg); ctx.closePath();
      const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      g.addColorStop(0, mix(col, 'w', 0.18)); g.addColorStop(0.75, col); g.addColorStop(1, mix(col, 'k', 0.18));
      ctx.fillStyle = g; ctx.fill();
      if (highlight !== undefined && highlight !== i) { ctx.fillStyle = 'rgba(8,12,24,.6)'; ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.5, r * 0.006); ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a0 + seg / 2);
      const dark = lum(col) > 0.45;
      ctx.fillStyle = (highlight !== undefined && highlight !== i) ? 'rgba(255,255,255,.55)' : dark ? '#111521' : '#ffffff';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const maxW = r * 0.7;
      let fs = Math.min(r * 0.12, seg * r * 0.5);
      const font = f => `700 ${Math.round(f)}px "Segoe UI Semibold", "Segoe UI", system-ui, sans-serif`;
      ctx.font = font(fs);
      let label = String(entries[i]);
      while (ctx.measureText(label).width > maxW && fs > r * 0.055) { fs *= 0.92; ctx.font = font(fs); }
      while (ctx.measureText(label).width > maxW && label.length > 3) label = label.slice(0, -2) + '…';
      if (!dark) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = r * 0.012; ctx.shadowOffsetY = r * 0.004; }
      ctx.fillText(label, r * 0.9, 0);
      ctx.restore();
    }
    if (highlight !== undefined) {
      const a0 = highlight * seg - Math.PI / 2;
      ctx.save(); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r - r * 0.01, a0, a0 + seg); ctx.closePath();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.02; ctx.shadowColor = 'rgba(255,255,255,.8)'; ctx.shadowBlur = r * 0.05; ctx.stroke(); ctx.restore();
    }
    // rim (even all the way round, so it looks the same however it's turned) + pegs
    ctx.beginPath(); ctx.arc(cx, cy, r + rimW / 2, 0, Math.PI * 2); ctx.strokeStyle = '#e9edf5'; ctx.lineWidth = rimW; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r + rimW, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = Math.max(1, r * 0.004); ctx.stroke();
    if (n <= 60) for (let i = 0; i < n; i++) {
      const a = i * seg - Math.PI / 2;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * (r + rimW / 2), cy + Math.sin(a) * (r + rimW / 2), rimW * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#8a95ad'; ctx.fill();
    }
    faceCache.set(el, { key, canvas: cv });
    return cv;
  }
  // Still parts: shadow + title underneath, hub on top, and the pointer (drawn once per size).
  function wheelLayers(el, w, h) {
    const key = [w, h, el.title || ''].join('|');
    const c0 = layerCache.get(el);
    if (c0 && c0.key === key) return c0;
    const { r, cx, cy, titleH } = wheelLayout(w, h, el);
    const bg = newCanvas(w, h), b = bg.getContext('2d');
    if (el.title) {
      b.save(); b.font = `700 ${Math.round(titleH * 0.5)}px "Segoe UI Semibold", "Segoe UI", system-ui, sans-serif`;
      b.textAlign = 'center'; b.textBaseline = 'middle'; b.fillStyle = '#ffffff';
      b.shadowColor = 'rgba(0,0,0,.45)'; b.shadowBlur = titleH * 0.15; b.shadowOffsetY = titleH * 0.04;
      b.fillText(el.title, cx, titleH * 0.6); b.restore();
    }
    b.save(); b.beginPath(); b.arc(cx, cy + r * 0.03, r * 1.04, 0, Math.PI * 2); b.fillStyle = 'rgba(0,0,0,.35)'; b.filter = `blur(${Math.round(r * 0.04)}px)`; b.fill(); b.restore();
    const hs = Math.ceil(r * 0.36), hub = newCanvas(hs, hs), u = hub.getContext('2d'), hc = hs / 2;
    const hg = u.createRadialGradient(hc - r * 0.03, hc - r * 0.04, r * 0.01, hc, hc, r * 0.13);
    hg.addColorStop(0, '#ffffff'); hg.addColorStop(1, '#d5dbe8');
    u.save(); u.shadowColor = 'rgba(0,0,0,.35)'; u.shadowBlur = r * 0.04; u.shadowOffsetY = r * 0.01;
    u.beginPath(); u.arc(hc, hc, r * 0.12, 0, Math.PI * 2); u.fillStyle = hg; u.fill(); u.restore();
    u.beginPath(); u.arc(hc, hc, r * 0.045, 0, Math.PI * 2); u.fillStyle = '#2a3552'; u.fill();
    const ps = Math.ceil(r * 0.32), ptr = newCanvas(ps, ps), q = ptr.getContext('2d'), pc = ps / 2;
    q.translate(pc, pc * 0.8);
    q.beginPath(); q.moveTo(-r * 0.065, -r * 0.075); q.quadraticCurveTo(0, -r * 0.1, r * 0.065, -r * 0.075); q.lineTo(0, r * 0.1); q.closePath();
    q.shadowColor = 'rgba(0,0,0,.5)'; q.shadowBlur = r * 0.03; q.shadowOffsetY = r * 0.01; q.fillStyle = '#ffffff'; q.fill();
    q.shadowColor = 'transparent'; q.lineWidth = r * 0.008; q.strokeStyle = '#c9d1e3'; q.stroke();
    const out = { key, bg, hub, ptr, r, cx, cy, ptrAnchor: [pc, pc * 0.8] };
    layerCache.set(el, out);
    return out;
  }
  // Live wheel built from layers: only the face turns (a GPU transform), so spinning stays smooth
  // at any resolution. Returns a small controller the output window uses to spin it.
  function mountWheel(box, el, q) {
    const W0 = el.w, H0 = el.h;
    const entries = wheelEntries(el);
    const lay = wheelLayout(W0, H0, el);
    const bg = mk('canvas', 'bp-wheel', box);
    bg.width = Math.max(32, Math.round(W0 * q)); bg.height = Math.max(18, Math.round(H0 * q));
    css(bg, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' });
    const ctl = { el, angle: el.angle || 0, flick: 0, highlight: undefined, setAngle() {}, setFlick() {}, setHighlight() {}, canvas: bg, box };
    if (!entries.length) { drawWheel(bg, el, 0); return ctl; }
    const L = wheelLayers(el, bg.width, bg.height);
    bg.getContext('2d').drawImage(L.bg, 0, 0);
    const rS = lay.r, rimS = rS * 0.045;
    const place = (cv, cssW, cssH, left, top) => css(cv, { position: 'absolute', left: left + 'px', top: top + 'px', width: cssW + 'px', height: cssH + 'px', willChange: 'transform' });
    // face
    const faceC = mk('canvas', 'bp-wheel-face', box);
    const paintFace = () => {
      const f = wheelFace(el, L.r, entries, ctl.highlight);
      faceC.width = f.width; faceC.height = f.height;
      const c = faceC.getContext('2d'); c.clearRect(0, 0, f.width, f.height); c.drawImage(f, 0, 0);
    };
    paintFace();
    const faceS = faceC.width / q;
    place(faceC, faceS, faceS, lay.cx - faceS / 2, lay.cy - faceS / 2);
    // hub + pointer
    const hubC = mk('canvas', null, box); hubC.width = L.hub.width; hubC.height = L.hub.height; hubC.getContext('2d').drawImage(L.hub, 0, 0);
    const hubS = hubC.width / q; place(hubC, hubS, hubS, lay.cx - hubS / 2, lay.cy - hubS / 2);
    const ptrC = mk('canvas', null, box); ptrC.width = L.ptr.width; ptrC.height = L.ptr.height; ptrC.getContext('2d').drawImage(L.ptr, 0, 0);
    const ptrS = ptrC.width / q, ax = L.ptrAnchor[0] / q, ay = L.ptrAnchor[1] / q;
    place(ptrC, ptrS, ptrS, lay.cx - ax, lay.cy - rS - rimS * 0.4 - ay);
    ptrC.style.transformOrigin = ax + 'px ' + ay + 'px';
    ctl.setAngle = a => { ctl.angle = a; faceC.style.transform = `rotate(${a}rad)`; };
    ctl.setFlick = f => { ctl.flick = f; ptrC.style.transform = f ? `rotate(${f}rad)` : ''; };
    ctl.setHighlight = i => { ctl.highlight = i; paintFace(); };
    ctl.setAngle(ctl.angle);
    return ctl;
  }
  // angle: rotation of the wheel. highlight: winning segment index. flick: pointer wobble (radians).
  function drawWheel(canvas, el, angle, highlight, flick) {
    const entries = wheelEntries(el);
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const L = wheelLayers(el, w, h);
    const { r, cx, cy } = L;
    if (!entries.length) {
      if (el.title) ctx.drawImage(L.bg, 0, 0);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fill();
      ctx.lineWidth = r * 0.02; ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = `600 ${Math.round(r * 0.11)}px "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(el.entries && el.entries.length ? 'Everyone has been picked' : 'Add names to the wheel', cx, cy); return;
    }
    ctx.drawImage(L.bg, 0, 0);
    const face = wheelFace(el, r, entries, highlight);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(angle); ctx.drawImage(face, -face.width / 2, -face.height / 2); ctx.restore();
    ctx.drawImage(L.hub, cx - L.hub.width / 2, cy - L.hub.height / 2);
    const rimW = r * 0.045;
    ctx.save(); ctx.translate(cx, cy - r - rimW * 0.4); if (flick) ctx.rotate(flick); ctx.drawImage(L.ptr, -L.ptrAnchor[0], -L.ptrAnchor[1]); ctx.restore();
  }
  function wheelEntries(el) { return (el.entries || []).filter(e => !(el.removed || []).includes(e)); }

  function applyTextStyle(div, st, scaleSize) {
    css(div, {
      fontFamily: `"${st.font || 'Segoe UI'}", "Segoe UI", Arial, sans-serif`, fontSize: (st.size || 72) * (scaleSize || 1) + 'px', color: st.color || '#fff',
      fontWeight: st.bold ? '700' : '400', fontStyle: st.italic ? 'italic' : 'normal', textAlign: st.align || 'center', lineHeight: st.lineHeight || 1.2,
      textShadow: st.shadow ? '0 4px 14px rgba(0,0,0,.55), 0 1px 3px rgba(0,0,0,.6)' : 'none',
      WebkitTextStroke: st.outline ? `${st.outline.width || 2}px ${st.outline.color || '#000'}` : '',
      background: st.fill || 'transparent', borderRadius: (st.radius || 0) + 'px', textTransform: st.uppercase ? 'uppercase' : 'none',
      letterSpacing: st.letterSpacing ? st.letterSpacing + 'px' : ''
    });
    if (st.outlineBox) css(div, { border: `${st.outlineBox.width}px solid ${st.outlineBox.color}` });
  }

  function textNode(el, inner) {
    if (el.rich && el.rich.length) {
      for (const p of el.rich) {
        const pd = mk('div', 'bp-p', inner);
        if (p.align) pd.style.textAlign = p.align;
        let any = false;
        for (const r of p.runs) {
          if (r.t === '\n') { mk('br', null, pd); continue; }
          const sp = mk('span', null, pd); sp.textContent = r.t; any = any || !!r.t;
          if (r.size) sp.style.fontSize = r.size + 'px';
          if (r.color) sp.style.color = r.color;
          if (r.b !== undefined) sp.style.fontWeight = r.b ? '700' : '400';
          if (r.i) sp.style.fontStyle = 'italic';
          if (r.u) sp.style.textDecoration = 'underline';
          if (r.font) sp.style.fontFamily = `"${r.font}", "Segoe UI", sans-serif`;
        }
        if (!any) pd.innerHTML = '&nbsp;';
      }
    } else {
      inner.textContent = el.text || '';
    }
  }

  function autoFit(box, inner, el) {
    const base = (el.style && el.style.size) || 72;
    let size = base;
    inner.style.fontSize = size + 'px';
    for (let i = 0; i < 14 && (inner.scrollHeight > box.clientHeight + 2 || inner.scrollWidth > box.clientWidth + 2) && size > 12; i++) {
      size = Math.floor(size * 0.9); inner.style.fontSize = size + 'px';
    }
  }

  function renderElement(stage, el, opts) {
    const box = mk('div', 'bp-el bp-' + el.kind, stage);
    box.dataset.id = el.id;
    css(box, { position: 'absolute', left: el.x + 'px', top: el.y + 'px', width: el.w + 'px', height: el.h + 'px', transform: el.rotation ? `rotate(${el.rotation}deg)` : '', opacity: el.opacity !== undefined ? el.opacity : 1 });
    const mediaUrl = opts.mediaUrl || (f => f);
    switch (el.kind) {
      case 'text': {
        const st = el.style || {};
        css(box, { display: 'flex', flexDirection: 'column', justifyContent: st.valign === 'top' ? 'flex-start' : st.valign === 'bottom' ? 'flex-end' : 'center', overflow: 'hidden', padding: (st.padding !== undefined ? st.padding : (st.fill ? 24 : 8)) + 'px', boxSizing: 'border-box' });
        applyTextStyle(box, st);
        const inner = mk('div', 'bp-text', box);
        css(inner, { whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: '100%' });
        textNode(el, inner);
        if (opts.footerFor === el) {}
        if (st.autoFit && !el.rich) (opts.fitQueue || []).push(() => autoFit(box, inner, el));
        break;
      }
      case 'image': {
        const img = mk('img', null, box);
        img.draggable = false;
        img.src = mediaUrl(el.src);
        css(img, { width: '100%', height: '100%', objectFit: fitMap[el.fit] || 'contain', display: 'block' });
        if (el.radius) css(img, { borderRadius: el.radius + 'px' });
        break;
      }
      case 'video': {
        if (!opts.live) { stillVideo(box, mediaUrl(el.src), el.inPoint || 1, { width: '100%', height: '100%', objectFit: fitMap[el.fit] || 'contain', display: 'block' }); break; }
        const v = mk('video', null, box);
        v.src = mediaUrl(el.src) + (opts.live ? '' : '#t=' + (el.inPoint || 1));
        v.muted = !opts.live || !!el.muted || !!opts.muted; v.loop = !!el.loop; v.playsInline = true; v.preload = opts.live ? 'auto' : 'metadata';
        if (opts.live) { v.autoplay = true; v.play && v.play().catch(() => {}); if (opts.onVideo) opts.onVideo(v, el); }
        css(v, { width: '100%', height: '100%', objectFit: fitMap[el.fit] || 'contain', display: 'block' });
        break;
      }
      case 'shape': {
        css(box, { background: el.fill || 'transparent', borderRadius: el.shape === 'ellipse' ? '50%' : (el.radius || 0) + 'px', boxSizing: 'border-box' });
        if (el.stroke) css(box, el.shape === 'line' ? { borderTop: `${el.stroke.width}px solid ${el.stroke.color}`, height: '0px', top: (el.y + el.h / 2) + 'px' } : { border: `${el.stroke.width}px solid ${el.stroke.color}` });
        break;
      }
      case 'web': {
        // An imported page (HTML, React or Mermaid artifact) is stored with the media, so it works offline and on every PC
        if (el.file) el = Object.assign({}, el, { url: opts.mediaUrl ? opts.mediaUrl(el.file) : el.file });
        if (opts.live && opts.webview) {
          const wv = document.createElement('webview');
          wv.setAttribute('src', el.url || 'about:blank');
          wv.setAttribute('partition', 'persist:web');
          wv.setAttribute('allowpopups', 'false');
          css(wv, { width: '100%', height: '100%', display: 'flex' });
          box.appendChild(wv);
          wv.addEventListener('dom-ready', () => { try { if (el.zoom && el.zoom !== 1) wv.setZoomFactor(el.zoom); if (el.muted) wv.setAudioMuted(true); if (el.scrollY) wv.executeJavaScript(`window.scrollTo(0, ${+el.scrollY})`); } catch (e) {} });
          if (el.refresh > 0) { const t = setInterval(() => { if (!wv.isConnected) return clearInterval(t); try { wv.reload(); } catch (e) {} }, el.refresh * 1000); }
        } else if (opts.live) {
          const f = mk('iframe', null, box); f.src = el.url || 'about:blank'; css(f, { width: '100%', height: '100%', border: '0', background: '#fff' });
        } else placeholder(box, '🌐', el.file ? (el.title || 'Page') : el.url ? el.url.replace(/^https?:\/\//, '') : 'Website');
        break;
      }
      case 'capture':
      case 'camera': {
        if (opts.live && opts.getStream) {
          const v = mk('video', null, box); v.muted = true; v.autoplay = true; v.playsInline = true;
          css(v, { width: '100%', height: '100%', objectFit: fitMap[el.fit] || 'contain', display: 'block', background: '#000' });
          if (el.crop) css(v, { objectFit: 'cover' });
          opts.getStream(el).then(s => { if (s) { v.srcObject = s; v.play().catch(() => {}); } }).catch(() => placeholder(box, '⚠', 'Source not available'));
          if (el.hideCursor) box.style.cursor = 'none';
        } else if (el.kind === 'capture' && el.snapshot) {
          // A recent picture of the window, with a small "live" label (the real window shows on the output).
          const img = mk('img', 'bp-snap', box); img.src = (opts.mediaUrl || (f => f))(el.snapshot); img.draggable = false; img.dataset.source = el.sourceId || '';
          css(img, { width: '100%', height: '100%', objectFit: fitMap[el.fit] || 'contain', display: 'block', background: '#000' });
          const tag = mk('div', null, box); tag.textContent = '● LIVE  ' + (el.sourceName || 'Window');
          css(tag, { position: 'absolute', left: '24px', top: '24px', padding: '10px 22px', borderRadius: '40px', background: 'rgba(0,0,0,.65)', color: '#fff', font: '700 34px "Segoe UI", sans-serif', maxWidth: '70%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
        } else placeholder(box, el.kind === 'camera' ? '◉' : '▭', el.sourceName || (el.kind === 'camera' ? 'Camera' : 'App / window'));
        break;
      }
      case 'game': {
        // Game plugins (shared/games.js): scoreboard, dice, quiz…
        const GM = (typeof window !== 'undefined' && window.BPGames) || null;
        if (!GM) { placeholder(box, '▦', 'Game'); break; }
        const ctl = GM.render(box, el, opts);
        if (opts.onGame && ctl) opts.onGame(ctl, el, box);
        break;
      }
      case 'backdrop': {
        // A plugin's default background, as a layer you can delete
        const GM = (typeof window !== 'undefined' && window.BPGames) || null;
        if (GM && GM.drawBackdrop) GM.drawBackdrop(box, el, opts); else css(box, { background: el.fill || 'transparent' });
        break;
      }
      case 'picker': {
        // Random name picker: a big card that shuffles through names, then lands on one.
        css(box, { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: (el.h * 0.05) + 'px', fontFamily: '"Segoe UI", system-ui, sans-serif', color: '#fff' });
        if (el.title) { const t = mk('div', 'bp-picker-title', box); t.textContent = el.title; css(t, { fontSize: Math.round(el.h * 0.075) + 'px', fontWeight: '700', textShadow: '0 4px 18px rgba(0,0,0,.45)' }); }
        const card = mk('div', 'bp-picker-card', box);
        css(card, { minWidth: '55%', maxWidth: '88%', padding: (el.h * 0.06) + 'px ' + (el.w * 0.05) + 'px', borderRadius: (el.h * 0.045) + 'px', background: el.cardColor || 'rgba(255,255,255,.10)', border: '3px solid rgba(255,255,255,.28)', boxShadow: '0 30px 80px rgba(0,0,0,.35)', textAlign: 'center', fontSize: Math.round(el.h * 0.15) + 'px', fontWeight: '800', lineHeight: '1.1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', transition: 'transform .15s' });
        const left = wheelEntries(el);
        card.textContent = left.length ? '?' : (el.entries && el.entries.length ? 'Everyone has been picked' : 'Add names');
        const sub = mk('div', 'bp-picker-sub', box);
        css(sub, { fontSize: Math.round(el.h * 0.035) + 'px', opacity: '.7' });
        sub.textContent = left.length ? left.length + ' name' + (left.length === 1 ? '' : 's') + ' left' : '';
        if (opts.onWheel) opts.onWheel(card, el);
        break;
      }
      case 'ticker': {
        // Scrolling ticker: a bar with text moving right to left.
        const st = el.style || {};
        css(box, { overflow: 'hidden', background: el.fill || 'rgba(10,16,32,.88)', display: 'flex', alignItems: 'center', borderRadius: (el.radius || 0) + 'px' });
        let lab = null;
        if (el.label) { lab = mk('div', 'bp-ticker-label', box); lab.textContent = el.label; css(lab, { flex: 'none', height: '100%', display: 'flex', alignItems: 'center', padding: '0 ' + Math.round(el.h * 0.45) + 'px', background: el.labelFill || '#c4322b', color: '#fff', fontFamily: '"Segoe UI", sans-serif', fontWeight: '800', fontSize: Math.round(el.h * 0.42) + 'px', letterSpacing: '.04em', textTransform: 'uppercase', zIndex: '1' }); }
        const lane = mk('div', null, box); css(lane, { position: 'relative', flex: '1', height: '100%', overflow: 'hidden' });
        const track = mk('div', 'bp-ticker-track', lane);
        const items = String(el.text || '').split(/\n+/).map(t => t.trim()).filter(Boolean);
        const sep = '     •     ';
        const line = items.join(sep) || 'Type your announcements';
        css(track, { position: 'absolute', top: '0', bottom: '0', left: '0', display: 'flex', alignItems: 'center', whiteSpace: 'pre', fontFamily: `"${st.font || 'Segoe UI'}", "Segoe UI", sans-serif`, fontWeight: st.bold === false ? '400' : '600', fontSize: Math.round(el.h * (st.scale || 0.5)) + 'px', color: st.color || '#ffffff' });
        track.textContent = line + sep;
        if (opts.live) {
          // Repeat the text so the loop is seamless, then scroll at a steady speed.
          track.textContent = (line + sep).repeat(2);
          requestAnimationFrame(() => {
            const half = track.scrollWidth / 2 || 1;
            const speed = el.speed || 140; // stage px per second
            track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-half}px)` }], { duration: half / speed * 1000, iterations: Infinity });
          });
        } else css(track, { left: '2%' });
        break;
      }
      case 'timer': {
        const st = el.style || {};
        css(box, { display: 'flex', flexDirection: 'column', justifyContent: 'center' });
        applyTextStyle(box, st);
        const inner = mk('div', 'bp-text', box);
        const started = opts.timerStart || null;
        const tick = () => {
          if (el.mode === 'clock') {
            const d = new Date();
            inner.textContent = d.toLocaleTimeString(el.clock24 ? 'en-GB' : 'en-AU', { hour: 'numeric', minute: '2-digit', second: el.showSeconds ? '2-digit' : undefined, hour12: !el.clock24 }).replace(/\s?(am|pm)$/i, m => el.hideAmPm ? '' : m.toLowerCase());
            return;
          }
          const rem = timerRemaining(el, started);
          inner.textContent = (rem <= 0 && el.mode !== 'stopwatch' && el.endText) ? el.endText : fmtTime(el.mode === 'stopwatch' ? rem : Math.max(el.allowNegative ? rem : 0, rem));
        };
        tick();
        if (opts.live) { const t = setInterval(() => { if (!box.isConnected) return clearInterval(t); tick(); }, 200); }
        break;
      }
      case 'wheel': {
        const ctl = mountWheel(box, el, opts.pxScale || 1);
        if (opts.onWheel) opts.onWheel(ctl, el);
        break;
      }
    }
    return box;
  }

  function placeholder(box, icon, label) {
    css(box, { background: 'repeating-linear-gradient(45deg, #1d2433, #1d2433 22px, #232b3d 22px, #232b3d 44px)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', color: '#c9d2e6', fontFamily: 'Segoe UI, sans-serif', gap: '12px', overflow: 'hidden', border: '3px solid #3a4560', boxSizing: 'border-box' });
    const i = mk('div', null, box); i.textContent = icon; i.style.fontSize = Math.min(160, parseInt(box.style.height) * 0.35) + 'px';
    const l = mk('div', null, box); l.textContent = label; css(l, { fontSize: Math.max(28, Math.min(64, parseInt(box.style.height) * 0.08)) + 'px', fontWeight: '600', maxWidth: '90%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
  }

  function paintBackground(stage, bg, opts) {
    bg = bg || { color: '#000' };
    if (bg.gradient && bg.gradient.length > 1) stage.style.background = `linear-gradient(160deg, ${bg.gradient.join(', ')})`;
    else stage.style.background = bg.color || '#000';
    if (bg.media) {
      const mediaUrl = opts.mediaUrl || (f => f);
      const kind = bg.kind || (/\.(mp4|mov|webm|m4v|mkv|avi|wmv)$/i.test(bg.media) ? 'video' : 'image');
      const holder = mk('div', 'bp-bg', stage);
      css(holder, { position: 'absolute', inset: '0' });
      let m;
      if (kind === 'video' && !opts.live) {
        m = stillVideo(holder, mediaUrl(bg.media), 1, {});
      } else if (kind === 'video') {
        m = mk('video', null, holder); m.src = mediaUrl(bg.media) + (opts.live ? '' : '#t=1'); m.muted = true; m.loop = !!bg.loop; m.playsInline = true; m.preload = opts.live ? 'auto' : 'metadata';
        if (opts.live) { m.autoplay = true; m.play && m.play().catch(() => {}); }
      } else { m = mk('img', null, holder); m.src = mediaUrl(bg.media); m.draggable = false; }
      const look = { width: '100%', height: '100%', objectFit: fitMap[bg.scale] || 'cover', display: 'block' };
      if (bg.blur) look.filter = `blur(${bg.blur}px)`;
      css(m, look); if (m.tagName === 'VIDEO' && !opts.live) m.__look = look;
      if (bg.dim) { const d = mk('div', null, holder); css(d, { position: 'absolute', inset: '0', background: `rgba(0,0,0,${bg.dim})` }); }
    }
  }

  // Media item (single image/video/audio file) as a slide.
  function renderMediaDoc(stage, doc, opts) {
    stage.style.background = '#000';
    const mediaUrl = opts.mediaUrl || (f => f);
    if (doc.kind === 'playlist') {
      if (opts.live) return; // music has no picture on the output
      css(stage, { background: 'linear-gradient(135deg,#1c2540,#2b1c40)' });
      placeholderPlaylist(stage, doc);
      return;
    }
    if (doc.kind === 'audio') {
      if (opts.live) return; // audio has no picture on the output
      css(stage, { background: 'linear-gradient(135deg,#1c2540,#2b1c40)' });
      placeholderMusic(stage, doc.name);
      return;
    }
    let m;
    const docLook = { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: fitMap[doc.scale] || 'contain', display: 'block' };
    if (doc.kind === 'video' && !opts.live) {
      if (doc.thumb && opts.thumbUrl) { m = mk('img', null, stage); m.src = opts.thumbUrl(doc.thumb); m.draggable = false; css(m, docLook); }
      else stillVideo(stage, mediaUrl(doc.file), doc.inPoint || 1, docLook);
      return;
    }
    if (doc.kind === 'video') {
      m = mk('video', null, stage); m.src = mediaUrl(doc.file) + (opts.live ? '' : '#t=' + (doc.inPoint || 1)); m.playsInline = true;
      m.preload = opts.live ? 'auto' : 'metadata'; m.muted = !opts.live || !!opts.muted; m.loop = !!doc.loop;
      if (opts.live) { if (opts.onVideo) opts.onVideo(m, doc); else { m.autoplay = true; m.play().catch(() => {}); } }
    } else { m = mk('img', null, stage); m.src = mediaUrl(doc.file); m.draggable = false; }
    css(m, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: fitMap[doc.scale] || 'contain', display: 'block' });
    if (doc.thumb && !opts.live && doc.kind === 'video' && opts.thumbUrl) { m.poster = opts.thumbUrl(doc.thumb); }
  }
  function placeholderMusic(stage, name) {
    const wrap = mk('div', null, stage);
    css(wrap, { position: 'absolute', inset: '0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '30px', color: '#fff', fontFamily: 'Segoe UI, sans-serif' });
    const i = mk('div', null, wrap); i.textContent = '♪'; css(i, { fontSize: '360px', lineHeight: '1', opacity: '.9' });
    const l = mk('div', null, wrap); l.textContent = name; css(l, { fontSize: '90px', fontWeight: '700', maxWidth: '85%', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
  }

  // A music playlist: its name and the first few songs
  function placeholderPlaylist(stage, doc) {
    const tracks = (doc.tracks || []).filter(t => !t.off);
    const wrap = mk('div', null, stage);
    css(wrap, { position: 'absolute', inset: '0', padding: '90px 120px', display: 'flex', flexDirection: 'column', gap: '26px', color: '#fff', fontFamily: 'Segoe UI, sans-serif', boxSizing: 'border-box' });
    const top = mk('div', null, wrap); css(top, { display: 'flex', alignItems: 'center', gap: '40px' });
    const i = mk('div', null, top); i.textContent = '♫'; css(i, { fontSize: '200px', lineHeight: '1', opacity: '.9' });
    const t = mk('div', null, top); css(t, { minWidth: '0' });
    const n = mk('div', null, t); n.textContent = doc.name || 'Playlist'; css(n, { fontSize: '96px', fontWeight: '700', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
    const total = tracks.reduce((a, x) => a + (x.dur || 0), 0);
    const sub = mk('div', null, t); sub.textContent = tracks.length + ' song' + (tracks.length === 1 ? '' : 's') + (total ? ' · ' + Math.round(total / 60) + ' min' : '') + (doc.shuffle ? ' · shuffle' : '');
    css(sub, { fontSize: '56px', opacity: '.7' });
    const list = mk('div', null, wrap); css(list, { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '20px' });
    tracks.slice(0, 5).forEach((x, k) => { const r = mk('div', null, list); r.textContent = (k + 1) + '.  ' + (x.name || ''); css(r, { fontSize: '58px', opacity: '.85', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }); });
    if (tracks.length > 5) { const r = mk('div', null, list); r.textContent = '+ ' + (tracks.length - 5) + ' more'; css(r, { fontSize: '50px', opacity: '.55' }); }
  }

  // Main entry: render(container, { slide, doc, ... }, opts)
  function render(container, what, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.style.overflow = 'hidden';
    const stage = mk('div', 'bp-stage', container);
    css(stage, { position: 'absolute', left: '0', top: '0', width: W + 'px', height: H + 'px', transformOrigin: '0 0', overflow: 'hidden' });
    const fitQueue = [];
    opts.fitQueue = fitQueue;
    // How many real pixels one stage pixel covers (used to draw canvases sharply).
    if (!opts.pxScale) {
      const cw = container.clientWidth, ch = container.clientHeight;
      const sc = cw && ch ? Math.min(cw / W, ch / H) : 1;
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      opts.pxScale = Math.max(0.2, Math.min(opts.live ? 3 : 1, sc * dpr));
    }
    const { slide, doc } = what || {};
    if (doc && doc.type === 'media') renderMediaDoc(stage, doc, opts);
    else if (slide) {
      paintBackground(stage, slide.background, opts);
      for (const el of slide.elements || []) if (!el.hidden) renderElement(stage, el, opts);
      if (what.footer) {
        const f = mk('div', 'bp-footer', stage);
        css(f, { position: 'absolute', left: '60px', right: '60px', bottom: '22px', fontFamily: 'Segoe UI, sans-serif', fontSize: '24px', color: 'rgba(255,255,255,.8)', textAlign: 'center', textShadow: '0 1px 3px rgba(0,0,0,.8)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
        f.textContent = what.footer;
      }
    }
    container.__stage = stage;
    stage.__fit = fitQueue.length ? () => { for (const f of fitQueue) f(); stage.__fit = null; } : null;
    scaleStage(container, stage);
    if (ro) ro.observe(container);
    if (stage.__fit && container.clientWidth) { /* fit after layout */ requestAnimationFrame(() => stage.__fit && stage.__fit()); }
    return stage;
  }

  // Put an already-drawn stage into a (new) box: no redraw, just re-scale. Used by the slide-grid cache.
  function adopt(container, stage) {
    container.innerHTML = '';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.style.overflow = 'hidden';
    container.appendChild(stage); container.__stage = stage;
    scaleStage(container, stage);
    if (ro) ro.observe(container);
    return stage;
  }

  function ccliFooter(doc, licence) {
    const c = doc && doc.ccli; if (!c) return '';
    const parts = [c.title || doc.name];
    if (c.authors) parts.push(c.authors);
    if (c.copyright) parts.push('© ' + c.copyright);
    if (c.songNumber) parts.push('CCLI Song # ' + c.songNumber);
    if (licence) parts.push('CCLI Licence # ' + licence);
    return parts.join('  ·  ');
  }

  root.BPRender = { W, H, render, adopt, renderElement, drawWheel, wheelEntries, fmtTime, timerRemaining, ccliFooter, scaleStage, applyTextStyle };
})(typeof self !== 'undefined' ? self : this);
