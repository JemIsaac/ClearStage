// Output window: shows exactly what the audience sees.
// Layers (bottom → top): media · slides · logo · test pattern · black.
(function () {
  const bp = window.bp;
  const $ = id => document.getElementById(id);
  let mediaBase = '', settings = {}, library = {};
  let current = { slideKey: null, mediaKey: null, audioKey: null, logo: true, black: false, test: null };
  let mediaEl = null, audioEl = $('audio'), slideVideoEl = null, slideVideoName = '';
  let liveWheels = [];
  let liveGames = []; // { el, ctl, box }
  const mediaUrl = f => /^(https?|file|data|blob):/.test(f) ? f : mediaBase + encodeURIComponent(f);

  // ---------- Logo ----------
  function logoSrc(campus) {
    const c = (library.campuses || []).find(c => c.id === campus);
    const f = (c && c.logo) || library.logo;
    return f ? mediaUrl(f) : ''; // no logo set: the screens just stay black
  }
  function paintLogo(campus) {
    const el = $('logo');
    const src = logoSrc(campus);
    if (el.dataset.src === src) return;
    el.innerHTML = ''; el.dataset.src = src;
    if (!src) return;
    const img = document.createElement('img'); img.src = src; el.appendChild(img);
  }

  // ---------- Transitions ----------
  // Real screen pixels per stage pixel, so canvases (wheel, fireworks) are drawn sharp on 4K / LED walls.
  function pxScale() {
    const w = innerWidth || screen.width || 1920, h = innerHeight || screen.height || 1080;
    return Math.max(0.5, Math.min(3, Math.min(w / 1920, h / 1080) * (devicePixelRatio || 1)));
  }
  // Swap in what's next on a layer. Pictures are loaded before anything changes (no blank flash), and a dissolve
  // fades the new picture in over the old one, which stays at full strength underneath, so the screen never dips darker.
  // (If the new one has see-through parts, the old one fades out at the same time instead.)
  const swapTok = new WeakMap();
  function swapInto(layer, build, transition, opts = {}) {
    const dur = transition && transition.type === 'dissolve' ? (transition.duration || 0.5) : 0;
    const old = [...layer.children];
    const tok = (swapTok.get(layer) || 0) + 1; swapTok.set(layer, tok);
    const buf = document.createElement('div'); buf.className = 'buf';
    buf.style.opacity = '0';
    buf.style.transitionDuration = '0s';
    layer.appendChild(buf);
    build(buf);
    const empty = !buf.childNodes.length;
    const go = () => {
      if (!buf.isConnected) return;
      // a newer swap started meanwhile: finish this one straight away
      const cut = !dur || swapTok.get(layer) !== tok;
      if (cut) { buf.style.opacity = '1'; old.forEach(cleanup); return; }
      buf.style.transitionDuration = dur + 's';
      const fadeOld = empty || !opts.opaque;
      requestAnimationFrame(() => {
        buf.style.opacity = '1';
        if (fadeOld) for (const o of old) { o.style.transitionDuration = dur + 's'; o.style.opacity = '0'; }
      });
      setTimeout(() => old.forEach(cleanup), dur * 1000 + 80);
    };
    whenReady(buf, empty ? 0 : 450).then(go);
  }
  // Wait (briefly) for pictures to decode and videos to have a first frame
  function whenReady(node, maxMs) {
    if (!maxMs) return Promise.resolve();
    const waits = [];
    node.querySelectorAll('img').forEach(img => { if (!img.complete) waits.push(new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); })); else if (img.decode) waits.push(img.decode().catch(() => {})); });
    node.querySelectorAll('video').forEach(v => { if (v.readyState < 2 && v.src) waits.push(new Promise(r => { v.addEventListener('loadeddata', r, { once: true }); v.addEventListener('error', r, { once: true }); })); });
    if (!waits.length) return new Promise(r => requestAnimationFrame(() => r()));
    return Promise.race([Promise.all(waits), new Promise(r => setTimeout(r, maxMs))]);
  }
  function cleanup(node) {
    node.querySelectorAll('video,audio').forEach(v => { try { v.pause(); v.removeAttribute('src'); v.srcObject && v.srcObject.getTracks().forEach(t => t.stop()); v.load(); } catch (e) {} });
    node.remove();
  }
  function setLayerVisible(layer, on, transition) {
    const dur = transition && transition.type === 'dissolve' ? (transition.duration || 0.5) : 0;
    layer.style.transitionDuration = dur + 's';
    layer.style.opacity = on ? '1' : '0';
  }

  // ---------- Live sources ----------
  async function getStream(el) {
    if (!navigator.mediaDevices) return null;
    if (el.kind === 'camera') return navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: el.deviceId ? { exact: el.deviceId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    const tryId = id => navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 3840, maxHeight: 2160, maxFrameRate: 30 } } });
    try { return await tryId(el.sourceId); }
    catch (e) {
      // Window IDs change between sessions — find the window again by its name.
      const list = bp && bp.call ? await bp.call('capture:sources') : [];
      const m = list.find(s => s.name === el.sourceName) || list.find(s => el.sourceName && s.name.includes(el.sourceName.split(' - ')[0]));
      if (m) return tryId(m.id);
      throw e;
    }
  }

  // ---------- Loop types: off, normal (straight back to the start) or soft (fade down, start again, fade up) ----------
  const SOFT_OUT = 0.9, SOFT_IN = 0.6;
  function setLoop(el, mode) {
    if (!el) return;
    el.__loopMode = mode || 'off';
    el.loop = el.__loopMode === 'normal';
    if (el.__loopMode !== 'soft') { el.style && (el.style.opacity = ''); if (el.__baseVol !== undefined && !el.__fading) el.volume = el.__baseVol; }
  }
  const loopModeOf = item => (item && (item.loop || item.end === 'loop')) ? (item.loopMode === 'soft' ? 'soft' : 'normal') : 'off';
  function softRestart(el) {
    if (el.__restarting) return; el.__restarting = true;
    const base = el.__baseVol !== undefined ? el.__baseVol : 1, isV = el.tagName === 'VIDEO';
    try { el.currentTime = el.__inPoint || 0; } catch (e) {}
    el.play().catch(() => {});
    const t0 = performance.now();
    const iv = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / (SOFT_IN * 1000)); el.volume = base * k; if (isV) el.style.opacity = String(k); if (k >= 1) { clearInterval(iv); el.__restarting = false; if (isV) el.style.opacity = ''; } }, 30);
  }
  setInterval(() => {
    for (const el of [mediaEl, audioEl, slideVideoEl]) {
      if (!el || el.__loopMode !== 'soft' || el.__restarting || el.paused || !el.duration) continue;
      const end = el.__outPoint || el.duration, left = end - el.currentTime, base = el.__baseVol !== undefined ? el.__baseVol : 1;
      if (left > SOFT_OUT) continue;
      const k = Math.max(0, left / SOFT_OUT);
      el.volume = base * k; if (el.tagName === 'VIDEO') el.style.opacity = String(k);
      if (left <= 0.07) softRestart(el);
    }
  }, 30);

  function wireVideo(v, item) {
    mediaEl = v; meterFor(v);
    v.volume = item.volume !== undefined ? Math.max(0, Math.min(1, item.volume)) : 1;
    v.__baseVol = v.volume; v.__inPoint = item.inPoint || 0; v.__outPoint = item.outPoint || 0;
    setLoop(v, loopModeOf(item));
    const start = item.__resumeAt || item.inPoint || 0;
    const go = () => { if (start) try { v.currentTime = start; } catch (e) {} v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); };
    if (v.readyState >= 1) go(); else v.addEventListener('loadedmetadata', go, { once: true });
    v.addEventListener('timeupdate', () => { if (item.outPoint && v.currentTime >= item.outPoint && v.__loopMode !== 'soft') { if (v.__loopMode === 'normal') v.currentTime = item.inPoint || 0; else { v.pause(); ended('media', item); } } });
    v.addEventListener('ended', () => { if (v.__loopMode === 'soft') softRestart(v); else ended('media', item); });
  }
  function ended(layer, item) { report({ important: true, event: 'ended', layer, docId: item && item.id }); }

  // A transition can be 'cut' / 'dissolve' (older items) or { type, duration }.
  function trOf(t, fallback) {
    if (!t) return fallback;
    if (typeof t === 'string') return { type: t, duration: fallback.duration || 0.5 };
    return { type: t.type || 'dissolve', duration: t.duration !== undefined ? t.duration : (fallback.duration || 0.5) };
  }

  // ---------- Apply live state ----------
  function apply(p) {
    if (!p) return;
    const tr = p.transition || settings.transition || { type: 'dissolve', duration: 0.5 };
    paintLogo(p.campus);

    // Media layer (full-screen image/video items)
    const mk = p.media ? p.media.key : null;
    if (mk !== current.mediaKey) {
      current.mediaKey = mk;
      mediaEl = null;
      if (p.media) {
        const doc = Object.assign({}, p.media.doc, { __resumeAt: p.resume ? p.media.resumeAt : 0 });
        swapInto($('media'), buf => BPRender.render(buf, { doc }, { live: true, pxScale: pxScale(), mediaUrl, onVideo: wireVideo }), trOf(p.media.transition, tr), { opaque: true });
      } else swapInto($('media'), () => {}, tr);
    }

    // Slide layer
    const sk = p.slide ? p.slide.key : null;
    if (sk !== current.slideKey) {
      // The wheel's winner banner belongs to the wheel slide only.
      const sameSlide = p.slide && p.slide.slideId && p.slide.slideId === current.slideId;
      if (!sameSlide) { $('banner').classList.remove('on'); stopWinSound(400); }
      current.slideKey = sk;
      current.slideId = p.slide ? p.slide.slideId : null;
      liveWheels = [];
      liveGames.forEach(g => { try { g.ctl.destroy && g.ctl.destroy(); } catch (e) {} });
      liveGames = [];
      if (p.slide) {
        swapInto($('slides'), buf => BPRender.render(buf, { slide: p.slide.slide, footer: p.slide.footer }, {
          live: true, pxScale: pxScale(), webview: !!(bp && bp.isElectron), mediaUrl, getStream, timerStart: p.slide.timerStart,
          onVideo: (v, el) => { slideVideoEl = v; slideVideoName = el.name || 'Video on slide'; meterFor(v); v.muted = !!el.muted; v.__baseVol = v.volume; v.__inPoint = +el.inPoint || 0; v.__outPoint = +el.outPoint || 0; setLoop(v, el.loop ? (el.loopMode === 'soft' ? 'soft' : 'normal') : 'off');
            if (v.__inPoint) { const seekIn = () => { try { v.currentTime = v.__inPoint; } catch (e) {} }; if (v.readyState >= 1) seekIn(); else v.addEventListener('loadedmetadata', seekIn, { once: true }); }
            if (v.__outPoint || v.__inPoint) { v.loop = false; v.addEventListener('timeupdate', () => { const out = v.__outPoint || v.duration; if (!out || v.currentTime < out - 0.05 || v.__loopMode === 'soft') return; if (v.__loopMode === 'normal') { v.currentTime = v.__inPoint || 0; v.play().catch(() => {}); } else if (!v.paused) { v.pause(); report({ important: true, event: 'ended', layer: 'slideVideo' }); } }); }
            v.play().catch(() => {}); v.addEventListener('ended', () => { if (v.__loopMode === 'soft') softRestart(v); else report({ important: true, event: 'ended', layer: 'slideVideo' }); }); },
          onWheel: (ctl, el) => { liveWheels.push({ canvas: ctl, ctl: ctl.setAngle ? ctl : null, el, angle: el.angle || 0 }); if (el.link && el.lastWinner && !sameSlide) setTimeout(() => showResult(el, el.lastWinner), 300); },  // linked copies show the latest result
          onGame: (ctl, el, box) => liveGames.push({ el, ctl, box })
        }), trOf(p.slide.transition, tr), { opaque: !!(p.slide.slide.background && !p.slide.slide.background.transparent) });
      } else swapInto($('slides'), () => {}, tr);
    }

    // Overlay layer (ticker etc.) sits above slides and media.
    const ok = p.overlay ? p.overlay.key : null;
    if (ok !== current.overlayKey) {
      current.overlayKey = ok;
      if (p.overlay) {
        const sl = Object.assign({}, p.overlay.slide, { background: { color: 'transparent' } });
        swapInto($('overlay'), buf => BPRender.render(buf, { slide: sl }, { live: true, pxScale: pxScale(), mediaUrl, timerStart: p.overlay.timerStart }), trOf(null, tr));
        // render() paints the stage background; keep the overlay see-through.
        requestAnimationFrame(() => $('overlay').querySelectorAll('.bp-stage').forEach(st => { st.style.background = 'transparent'; }));
      } else swapInto($('overlay'), () => {}, tr);
    }

    // Audio layer
    const ak = p.audio ? p.audio.key : null;
    if (ak !== current.audioKey) {
      current.audioKey = ak;
      if (p.audio) {
        // One audio file at a time: whatever is playing (another song, a winner clip) makes way for the new one.
        // Picking several quickly only plays the last one picked.
        const d = p.audio.doc, myKey = ak, resume = p.resume, resumeAt = p.audio.resumeAt;
        stopWinSound(250);
        const start = () => { if (current.audioKey === myKey) startAudio(d, (resume && resumeAt) || d.inPoint || 0); };
        const mix = +p.audio.crossfade || 0;
        if (mix > 0 && audioEl.src && !audioEl.paused && !resume) crossfadeTo(d, mix, !!p.audio.tempoMatch);
        else if (audioEl.src && !audioEl.paused) fadeAudio(0.25, start); else { fadeTok++; start(); }
      } else { current.audioDoc = null; fadeAudio(0.4); stopMixing(0.4); }
    }
    // Logo shows when nothing else is up (or when forced).
    const showLogo = p.logo || (!p.slide && !p.media);
    setLayerVisible($('logo'), showLogo, tr);
    setLayerVisible($('black'), !!p.black, { type: 'dissolve', duration: p.black !== current.black ? (tr.duration || 0.5) : 0 });
    current.black = !!p.black;
    setTest(p.test);
  }

  function startAudio(d, start) {
    fadeTok++;
    audioEl.pause();
    audioEl.__failed = false;
    audioEl.src = mediaUrl(d.file); meterFor(audioEl);
    audioEl.__file = d.file; audioEl.__tempo = d.tempo || tempoOf(d.file) || null; audioEl.playbackRate = 1;
    if (d.tempo && !tempoCache.has(d.file)) tempoCache.set(d.file, d.tempo);
    audioEl.volume = d.volume !== undefined ? d.volume : 1;
    audioEl.__baseVol = audioEl.volume; audioEl.__inPoint = d.inPoint || 0; audioEl.__outPoint = d.outPoint || 0;
    setLoop(audioEl, loopModeOf(d));
    audioEl.onloadedmetadata = () => { if (start) audioEl.currentTime = start; };
    audioEl.onended = () => { if (audioEl.__loopMode === 'soft') softRestart(audioEl); else ended('audio', d); };
    const el = audioEl;
    current.audioDoc = d;
    el.onerror = () => audioFail(el, d);
    playSafe(el, d);
  }
  // Play, and if it can't, say why (an unsupported file type, a missing file) instead of sitting there paused
  function playSafe(el, d) {
    const p = el.play();
    if (p && p.catch) p.catch(e => { if (e && e.name === 'AbortError') return; if (el === audioEl) audioFail(el, d, e && e.name); });
  }
  function audioFail(el, d, why) {
    if (el !== audioEl || !d || current.audioDoc !== d || el.__failed) return;
    el.__failed = true;
    const code = el.error ? el.error.code : 0; // 2 network/missing, 3 decode, 4 not supported
    report({ important: true, event: 'audioError', layer: 'audio', docId: d.id, file: d.file, why: why || (code === 4 ? 'unsupported' : code === 3 ? 'decode' : code === 2 ? 'missing' : 'error') });
  }
  // Play / pause that always works: if the player lost its song (an error, a fade-out), load it again first
  function resumeAudio() {
    if ((!audioEl.getAttribute('src') || audioEl.error) && current.audioKey && current.audioDoc) { audioEl.__failed = false; startAudio(current.audioDoc, 0); return; }
    playSafe(audioEl, current.audioDoc);
  }
  // Auto mix (music playlists): the song that's ending fades out while the next one fades in over the top.
  // The old song gets its own player for the overlap; the new one becomes the main music player.
  // Equal-power curves keep the overall loudness steady through the blend (no dip in the middle).
  const mixing = new Set();
  const CURVES = { in: k => Math.sin(k * Math.PI / 2), out: k => Math.cos(k * Math.PI / 2), smooth: k => k * k * (3 - 2 * k) };
  function rampVol(el, from, to, sec, done, curve) {
    const steps = Math.max(1, Math.round(sec * 30)); let i = 0;
    const shape = CURVES[curve] || null;
    el.volume = Math.max(0, Math.min(1, from));
    const t = setInterval(() => {
      if (el.__rampTok !== t) return clearInterval(t);
      i++;
      const target = typeof to === 'function' ? to() : to, k = i / steps;
      const v = curve === 'in' ? target * shape(k) : curve === 'out' ? from * shape(k) : from + (target - from) * CURVES.smooth(k);
      el.volume = Math.max(0, Math.min(1, v));
      if (i >= steps) { clearInterval(t); if (done) done(); }
    }, 1000 / 30);
    el.__rampTok = t;
    return t;
  }
  function glideRate(el, to, sec) {
    const from = el.playbackRate || 1, steps = Math.max(1, Math.round(sec * 10)); let i = 0;
    const t = setInterval(() => { if (!el.isConnected || el.paused && el.ended) return clearInterval(t); i++; el.playbackRate = from + (to - from) * CURVES.smooth(i / steps); if (i >= steps) clearInterval(t); }, 100);
  }
  // Tempo info (worked out by the control window and sent with each song) is remembered per file
  const tempoCache = new Map();
  function tempoOf(file) { return tempoCache.get(file) || null; }
  // The new song's speed nudged to the old one's (only small changes; pitch is kept)
  const rateFor = (from, to) => { if (!from || !to) return 1; let a = from; const opts = [a, a * 2, a / 2]; let best = 1, diff = 9; for (const f of opts) { const r = f / to; if (Math.abs(r - 1) < diff) { diff = Math.abs(r - 1); best = r; } } return diff <= 0.08 ? best : 1; };
  function crossfadeTo(d, sec, tempo) {
    fadeTok++;
    const old = audioEl;
    old.onended = null; old.loop = false; old.__loopMode = 'off';
    mixing.add(old);
    const next = document.createElement('audio');
    next.preload = 'auto'; next.id = old.id; old.removeAttribute('id');
    next.preservesPitch = true;
    (old.parentNode || document.body).appendChild(next);
    audioEl = next;
    const tIn = d.tempo || tempoOf(d.file), tOut = old.__tempo || tempoOf(old.__file);
    // Skip the silence at the start of the next song so it actually comes in
    let startAt = d.inPoint || (tIn && tIn.start > 0.05 ? Math.max(0, tIn.start - 0.05) : 0);
    let delay = 0, rate = 1;
    if (tempo && tIn && tOut && tIn.bpm && (tOut.tailBpm || tOut.bpm)) {
      const bpmOut = tOut.tailBpm || tOut.bpm, period = 60 / bpmOut;
      rate = rateFor(bpmOut, tIn.bpm);
      // Start the next song on one of its beats, exactly when the old one hits a beat
      const anchor = tOut.tailBeat || tOut.beat, now = old.currentTime;
      const nextBeat = anchor + Math.ceil((now - anchor) / period) * period;
      delay = Math.max(0, (nextBeat - now) / (old.playbackRate || 1));
      const p2 = 60 / tIn.bpm;
      startAt = tIn.beat >= startAt ? tIn.beat : tIn.beat + Math.ceil((startAt - tIn.beat) / p2) * p2;
    }
    const begin = () => {
      if (audioEl !== next) return;
      startAudio(d, startAt);
      next.playbackRate = rate;
      const base = next.__baseVol;
      rampVol(next, 0, () => next.__baseVol !== undefined ? next.__baseVol : base, sec, () => { if (rate !== 1) glideRate(next, 1, 8); }, 'in');
      rampVol(old, old.volume, 0, sec, () => { old.pause(); old.removeAttribute('src'); old.load(); mixing.delete(old); if (old !== audioEl && old.parentNode) old.remove(); }, 'out');
    };
    if (delay > 0.02) setTimeout(begin, delay * 1000); else begin();
  }
  function stopMixing(sec) {
    for (const el of mixing) rampVol(el, el.volume, 0, sec || 0.3, () => { el.pause(); el.removeAttribute('src'); mixing.delete(el); if (el !== audioEl && el.parentNode) el.remove(); });
  }

  // Fades the music out. Starting something else part-way through cancels the fade (it never stops the new song).
  let fadeTok = 0;
  function fadeAudio(sec, cb) {
    const a = audioEl, tok = ++fadeTok;
    a.__rampTok = null; // stops a mix fade-in that's still going
    if (a.paused) { if (!current.audioKey) { a.removeAttribute('src'); a.load(); } if (cb) cb(); return; }
    const v0 = a.volume, steps = Math.max(1, Math.round(sec * 30)); let i = 0;
    const t = setInterval(() => {
      if (tok !== fadeTok) return clearInterval(t);
      i++; a.volume = Math.max(0, v0 * (1 - i / steps));
      if (i >= steps) { clearInterval(t); a.pause(); a.volume = v0; if (!current.audioKey) { a.removeAttribute('src'); a.load(); } if (cb) cb(); }
    }, 1000 / 30);
  }

  // ---------- Test patterns ----------
  function setTest(kind) {
    const el = $('test');
    if (kind === current.test) return;
    current.test = kind;
    el.hidden = !kind; el.innerHTML = '';
    if (!kind) return;
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; el.appendChild(c);
    const g = c.getContext('2d');
    if (kind === 'bars') {
      const cols = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      cols.forEach((col, i) => { g.fillStyle = col; g.fillRect(i * 1920 / 7, 0, 1920 / 7 + 1, 720); });
      const low = ['#0000c0', '#111', '#c000c0', '#111', '#00c0c0', '#111', '#c0c0c0'];
      low.forEach((col, i) => { g.fillStyle = col; g.fillRect(i * 1920 / 7, 720, 1920 / 7 + 1, 90); });
      const grads = 1920 / 12; for (let i = 0; i < 12; i++) { const v = Math.round(i / 11 * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * grads, 810, grads + 1, 270); }
    } else if (kind === 'grid') {
      g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080); g.strokeStyle = '#fff'; g.lineWidth = 2;
      for (let x = 0; x <= 1920; x += 120) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1080); g.stroke(); }
      for (let y = 0; y <= 1080; y += 120) { g.beginPath(); g.moveTo(0, y); g.lineTo(1920, y); g.stroke(); }
      g.strokeStyle = '#ff3b3b'; g.lineWidth = 4; g.strokeRect(2, 2, 1916, 1076);
      g.beginPath(); g.arc(960, 540, 500, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(0, 0); g.lineTo(1920, 1080); g.moveTo(1920, 0); g.lineTo(0, 1080); g.stroke();
    } else if (kind === 'white' || kind === 'black' || kind === 'red' || kind === 'green' || kind === 'blue') {
      g.fillStyle = { white: '#fff', black: '#000', red: '#f00', green: '#0f0', blue: '#00f' }[kind]; g.fillRect(0, 0, 1920, 1080);
    } else if (kind === 'gradient') {
      const gr = g.createLinearGradient(0, 0, 1920, 0); gr.addColorStop(0, '#000'); gr.addColorStop(1, '#fff'); g.fillStyle = gr; g.fillRect(0, 0, 1920, 1080);
    }
    g.fillStyle = kind === 'white' ? '#000' : '#fff'; g.font = '600 34px "Segoe UI", sans-serif'; g.textAlign = 'center';
    g.fillText('ClearStage · ' + window.innerWidth * devicePixelRatio + '×' + window.innerHeight * devicePixelRatio, 960, kind === 'bars' ? 680 : 1040);
  }

  // ---------- Wheel ----------
  let audioCtx = null;
  function tick() {
    try {
      audioCtx = audioCtx || new AudioContext();
      const o = audioCtx.createOscillator(), gn = audioCtx.createGain(), f = audioCtx.createBiquadFilter();
      o.type = 'triangle'; o.frequency.value = 1900; f.type = 'lowpass'; f.frequency.value = 3200;
      gn.gain.setValueAtTime(0.07, audioCtx.currentTime); gn.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.035);
      o.connect(f).connect(gn).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.04);
    } catch (e) {}
  }
  function chime() {
    try {
      audioCtx = audioCtx || new AudioContext();
      [880, 1318.5].forEach((fq, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + i * 0.09;
        o.type = 'sine'; o.frequency.value = fq; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
        o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + 0.75);
      });
    } catch (e) {}
  }
  const reduced = el => !!(el.reducedMotion || settings.reducedMotion);

  // ---- Winner sounds: each name on a wheel/picker can have its own clip (a part of a song, start to end) ----
  let winAudio = null, winTick = 0;
  function stopWinSound(fadeMs) {
    const a = winAudio; if (!a) return;
    winAudio = null; clearInterval(winTick);
    if (!fadeMs) { try { a.pause(); a.src = ''; } catch (e) {} return; }
    const v0 = a.volume, t0 = performance.now();
    const iv = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / fadeMs); a.volume = v0 * (1 - k); if (k >= 1) { clearInterval(iv); try { a.pause(); a.src = ''; } catch (e) {} } }, 40);
  }
  function playWinSound(el, name) {
    stopWinSound(0);
    const all = el.winSounds || {}, s = all[name] || all['*'];
    if (!s || !s.file) return false;
    // One audio file at a time: a winner clip takes over from any music that's playing
    if (current.audioKey) { current.audioKey = null; fadeAudio(0.3); report({ important: true, event: 'audioReplaced', layer: 'audio' }); }
    const a = new Audio(mediaUrl(s.file)), vol = s.volume !== undefined ? s.volume : 1;
    const start = +s.start || 0, end = +s.end || 0, fade = s.fade !== false ? 1.2 : 0;
    a.volume = fade && start > 0 ? 0 : vol;
    winAudio = a;
    a.addEventListener('loadedmetadata', () => {
      if (winAudio !== a) return;
      try { a.currentTime = start; } catch (e) {}
      a.play().catch(() => {});
      const t0 = performance.now();
      winTick = setInterval(() => {
        if (winAudio !== a) return;
        const t = a.currentTime, stop = end > start ? end : a.duration || 0;
        // a short fade in (when starting mid-song) and fade out before the end point
        let v = vol;
        if (fade && start > 0) v = Math.min(v, vol * Math.min(1, (performance.now() - t0) / 400));
        if (fade && stop) v = Math.min(v, vol * Math.max(0, Math.min(1, (stop - t) / fade)));
        a.volume = Math.max(0, Math.min(1, v));
        if ((stop && t >= stop) || a.ended) stopWinSound(0);
      }, 40);
    }, { once: true });
    a.load();
    return true;
  }

  // Result card shown after a wheel spin or name pick (stays until the slide changes or the next spin).
  function showResult(el, name) {
    const b = $('banner');
    const main = el.resultText && el.resultText.includes('{name}') ? el.resultText.replace('{name}', name) : name;
    b.innerHTML = '';
    const card = document.createElement('div'); card.className = 'res-card';
    const k = document.createElement('div'); k.className = 'res-kicker'; k.textContent = el.title || (el.kind === 'picker' ? 'Picked' : 'Result');
    const n = document.createElement('div'); n.className = 'res-name'; n.textContent = main;
    card.append(k, n);
    if (el.resultText && !el.resultText.includes('{name}')) { const sub = document.createElement('div'); sub.className = 'res-sub'; sub.textContent = el.resultText; card.appendChild(sub); }
    b.appendChild(card);
    b.classList.toggle('reduced', reduced(el));
    b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
    const hasClip = playWinSound(el, name);
    if (el.sound !== false && !hasClip) chime();
    if (!reduced(el) && el.confetti !== false) confetti();
  }
  // Confetti: paper pieces that flutter as they fall, fired from both bottom corners and the middle.
  let confettiRaf = 0;
  function confetti() {
    const c = $('fx'); const ctx = c.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    const W = c.width, H = c.height, cols = ['#ffffff', '#ffd76a', '#ff5a8a', '#4da3ff', '#5cf2a0', '#c38bff', '#ff9f43'];
    const parts = [];
    const shoot = (x, y, ang, spread, n, speed) => { for (let i = 0; i < n; i++) { const a = ang + (Math.random() - 0.5) * spread, sp = speed * (0.55 + Math.random() * 0.6); parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, w: (7 + Math.random() * 7) * dpr, h: (4 + Math.random() * 4) * dpr, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.25, ph: Math.random() * 6.3, vp: 0.08 + Math.random() * 0.12, col: cols[Math.floor(Math.random() * cols.length)] }); } };
    shoot(0, H, -Math.PI / 3.2, 0.6, 110, H * 0.032);
    shoot(W, H, -Math.PI + Math.PI / 3.2, 0.6, 110, H * 0.032);
    shoot(W / 2, H * 0.62, -Math.PI / 2, 1.6, 90, H * 0.022);
    cancelAnimationFrame(confettiRaf);
    const t0 = performance.now(), life = 3600;
    const step = now => {
      const t = now - t0;
      ctx.clearRect(0, 0, W, H);
      const fade = t > life - 900 ? Math.max(0, (life - t) / 900) : 1;
      for (const p of parts) {
        p.vy += H * 0.00055; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.ph += p.vp;
        if (p.y > H + 40) continue;
        ctx.setTransform(Math.cos(p.rot), Math.sin(p.rot), -Math.sin(p.rot) * Math.cos(p.ph), Math.cos(p.rot) * Math.cos(p.ph), p.x, p.y);
        ctx.globalAlpha = fade; ctx.fillStyle = p.col; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      if (t < life) confettiRaf = requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
    };
    confettiRaf = requestAnimationFrame(step);
  }
  if (window.BPGames) {
    BPGames.isOutput = true; BPGames.celebrate = confetti;
    // Touch screens: taps on a game's on-screen keys go back to the operator, which decides the result.
    if (bp && bp.send) BPGames.input = (elId, op, args) => bp.send('output:gameInput', { elId, op, args });
  }

  function spin(cmd) {
    const w = liveWheels.find(w => w.el.id === cmd.elId) || liveWheels[0];
    if (!w) return;
    const entries = BPRender.wheelEntries(w.el);
    const n = entries.length; if (!n) return;
    const winner = Math.max(0, entries.indexOf(cmd.winner));
    $('banner').classList.remove('on'); stopWinSound(300);
    if (w.el.kind === 'picker') return pick(w, entries, winner);
    if (!w.ctl) return;
    if (w.ctl.highlight !== undefined) w.ctl.setHighlight(undefined);
    const seg = Math.PI * 2 / n;
    const jitter = (Math.random() - 0.5) * seg * 0.6;
    let target = -(winner + 0.5) * seg + jitter;
    const start = w.angle;
    const draw = (ang, hi, fl) => { w.ctl.setAngle(ang); w.ctl.setFlick(fl || 0); if (hi !== w.ctl.highlight) w.ctl.setHighlight(hi); };
    const done = () => { draw(w.angle, winner, 0); showResult(w.el, entries[winner]); report({ important: true, event: 'wheel', winner: entries[winner], elId: w.el.id }); };
    if (reduced(w.el)) {
      // Reduced motion: no spinning — fade to the result.
      target = target + Math.ceil((start - target) / (Math.PI * 2)) * Math.PI * 2;
      const bx = w.ctl.box; bx.style.transition = 'opacity .25s'; bx.style.opacity = '0.25';
      setTimeout(() => { w.angle = target; draw(w.angle, winner, 0); bx.style.opacity = '1'; setTimeout(done, 250); }, 260);
      return;
    }
    const turns = 5 + Math.floor(Math.random() * 3);
    target = target + Math.ceil((start - target) / (Math.PI * 2)) * Math.PI * 2 + turns * Math.PI * 2;
    const dur = (w.el.spinSeconds || 5) * 1000;
    const over = Math.min(seg * 0.18, 0.06); // tiny overshoot, then settle back
    const t0 = performance.now();
    let lastPeg = Math.floor((start) / seg), flick = 0, flickV = 0;
    const easeOut = k => 1 - Math.pow(1 - k, 4);
    const frame = now => {
      const k = Math.min(1, (now - t0) / dur);
      if (k < 0.9) w.angle = start + (target + over - start) * easeOut(k / 0.9);
      else { const k2 = (k - 0.9) / 0.1; w.angle = target + over * (1 - (0.5 - Math.cos(Math.PI * k2) / 2)); }
      const peg = Math.floor(w.angle / seg);
      if (peg !== lastPeg) { lastPeg = peg; flick = -0.35; flickV = 0; if (w.el.sound !== false) tick(); }
      flickV += -flick * 0.25; flickV *= 0.7; flick += flickV; // springy pointer
      draw(w.angle, undefined, flick);
      if (k < 1) requestAnimationFrame(frame); else done();
    };
    requestAnimationFrame(frame);
  }

  // Name picker: names roll past like a slot machine, slow down, and land on the winner.
  function pick(w, entries, winner) {
    const card = w.canvas; // the card element
    const el = w.el;
    const finish = () => {
      card.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: reduced(el) ? 1 : 460, easing: 'cubic-bezier(.2,1.4,.4,1)' });
      showResult(el, entries[winner]);
      report({ important: true, event: 'wheel', winner: entries[winner], elId: el.id });
    };
    if (reduced(el) || entries.length === 1) { card.style.transition = 'opacity .25s'; card.style.opacity = '0'; setTimeout(() => { card.textContent = entries[winner]; card.style.opacity = '1'; setTimeout(finish, 200); }, 250); return; }
    const dur = (el.spinSeconds || 4) * 1000;
    const fs = parseFloat(card.style.fontSize) || 100, lineH = fs * 1.1;
    const seq = []; let prev = -1;
    const count = Math.max(24, Math.round(dur / 85));
    for (let i = 0; i < count; i++) { let j; do { j = Math.floor(Math.random() * entries.length); } while (entries.length > 1 && j === prev); prev = j; seq.push(entries[j]); }
    if (seq[seq.length - 1] === entries[winner] && entries.length > 1) seq.pop();
    seq.push(entries[winner]);
    card.textContent = '';
    const win = document.createElement('div'); win.style.cssText = `height:${lineH}px;overflow:hidden;position:relative`;
    const strip = document.createElement('div'); strip.style.cssText = '';
    for (const name of seq) { const d = document.createElement('div'); d.textContent = name; d.style.cssText = `height:${lineH}px;line-height:${lineH}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`; strip.appendChild(d); }
    win.appendChild(strip); card.appendChild(win);
    const last = seq.length - 1, t0 = performance.now();
    let lastIdx = 0, lastTick = 0;
    const frame = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4), p = last * e;
      strip.style.transform = `translate3d(0,${(-p * lineH).toFixed(2)}px,0)`;
      const idx = Math.round(p);
      if (idx !== lastIdx) { lastIdx = idx; if (el.sound !== false && now - lastTick > 40) { lastTick = now; tick(); } }
      if (k < 1) requestAnimationFrame(frame); else finish();
    };
    requestAnimationFrame(frame);
  }

  // Decode upcoming pictures ahead of time (keeps the last few in memory).
  const preloaded = [];
  function preload(files) {
    for (const f of files || []) {
      if (preloaded.some(p => p.f === f)) continue;
      const img = new Image(); img.decoding = 'async'; img.src = mediaUrl(f);
      if (img.decode) img.decode().catch(() => {});
      preloaded.push({ f, img }); if (preloaded.length > 12) preloaded.shift();
    }
  }

  // ---------- Commands ----------
  function cmd(c) {
    if (!c) return;
    if (c.action === 'preload') return preload(c.files);
    if (c.action === 'game') {
      // A game move decided by the operator: animate it (or redraw if the game needs to).
      const g = liveGames.find(x => x.el.id === c.elId); if (!g) return;
      g.el = c.el;
      const r = g.ctl.update ? g.ctl.update(c.el, c.op, c.info || {}) : 'rerender';
      if (r === 'rerender') { try { g.ctl.destroy && g.ctl.destroy(); } catch (e) {} g.box.innerHTML = ''; g.ctl = BPGames.render(g.box, c.el, { live: true, pxScale: pxScale(), mediaUrl }) || {}; }
      return;
    }
    const vEl = c.action === 'media' ? mediaEl : c.action === 'slideVideo' ? slideVideoEl : null;
    if (vEl) {
      const mediaEl = vEl;
      if (c.op === 'play') mediaEl.play().catch(() => {});
      if (c.op === 'pause') mediaEl.pause();
      if (c.op === 'toggle') mediaEl.paused ? mediaEl.play().catch(() => {}) : mediaEl.pause();
      if (c.op === 'restart') { mediaEl.currentTime = 0; mediaEl.play().catch(() => {}); }
      if (c.op === 'seek') mediaEl.currentTime = c.t;
      if (c.op === 'skip') mediaEl.currentTime = Math.max(0, Math.min((mediaEl.duration || 0) - 0.1, mediaEl.currentTime + c.by));
      if (c.op === 'volume') { mediaEl.volume = c.value; mediaEl.__baseVol = c.value; }
      if (c.op === 'loop') setLoop(mediaEl, c.value ? (c.mode || (mediaEl.__loopMode !== 'off' && mediaEl.__loopMode) || 'normal') : 'off');
    }
    if (c.action === 'audio') {
      if (c.op === 'play') resumeAudio();
      if (['pause', 'toggle', 'restart', 'fadeOut', 'seek'].includes(c.op)) stopMixing(0.3);
      if (c.op === 'pause') audioEl.pause();
      if (c.op === 'toggle') audioEl.paused ? resumeAudio() : audioEl.pause();
      if (c.op === 'restart') { if (!audioEl.getAttribute('src') || audioEl.error) resumeAudio(); else { audioEl.currentTime = 0; playSafe(audioEl, current.audioDoc); } }
      if (c.op === 'seek') audioEl.currentTime = c.t;
      if (c.op === 'fadeOut') fadeAudio(c.seconds || 3, () => report({ important: true, event: 'audioFaded' }));
      if (c.op === 'volume') { audioEl.volume = c.value; audioEl.__baseVol = c.value; }
      if (c.op === 'loop') setLoop(audioEl, c.value ? (c.mode || (audioEl.__loopMode !== 'off' && audioEl.__loopMode) || 'normal') : 'off');
      if (c.op === 'skip') audioEl.currentTime = Math.max(0, Math.min((audioEl.duration || 0) - 0.1, audioEl.currentTime + c.by));
    }
    if (c.action === 'wheel' && c.op === 'spin') spin(c);
    if (c.action === 'banner') { $('banner').classList.remove('on'); stopWinSound(300); }
    if (c.action === 'winsound' && c.op === 'stop') stopWinSound(500);
  }

  // ---------- Audio meters ----------
  // Listens to a copy of the sound (captureStream), so it can never mute or change what the audience hears.
  let actx = null;
  const meters = new Map(); // element -> { aL, aR, buf, peakL, peakR, heard }
  function meterFor(el) {
    if (!el || meters.has(el)) return meters.get(el);
    const m = { peakL: 0, peakR: 0, heard: false, ok: false };
    meters.set(el, m);
    const hook = () => {
      if (m.ok) return;
      try {
        const stream = el.captureStream ? el.captureStream() : null;
        if (!stream) return;
        const connect = () => {
          const tracks = stream.getAudioTracks(); if (!tracks.length || m.ok) return;
          actx = actx || new AudioContext();
          if (actx.state === 'suspended') actx.resume().catch(() => {});
          const src = actx.createMediaStreamSource(new MediaStream(tracks));
          const split = actx.createChannelSplitter(2);
          m.aL = actx.createAnalyser(); m.aR = actx.createAnalyser(); m.aL.fftSize = m.aR.fftSize = 1024;
          const mute = actx.createGain(); mute.gain.value = 0;
          src.connect(split); split.connect(m.aL, 0); split.connect(m.aR, 1);
          m.aL.connect(mute); m.aR.connect(mute); mute.connect(actx.destination);
          m.buf = new Float32Array(m.aL.fftSize); m.src = src; m.ok = true;
        };
        connect(); stream.addEventListener('addtrack', connect);
      } catch (e) { m.error = e.message; }
    };
    if (el.readyState >= 2 && !el.paused) hook(); el.addEventListener('playing', hook);
    return m;
  }
  function peak(an, buf) { an.getFloatTimeDomainData(buf); let p = 0; for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > p) p = v; } return p; }
  function meterLoop() {
    for (const [el, m] of meters) {
      if (!el.isConnected && el !== audioEl) { meters.delete(el); try { m.src && m.src.disconnect(); } catch (e) {} continue; }
      if (!m.ok) continue;
      const l = peak(m.aL, m.buf), r = peak(m.aR, m.buf);
      m.peakL = Math.max(m.peakL, l); m.peakR = Math.max(m.peakR, r);
      m.fastL = Math.max(m.fastL || 0, l); m.fastR = Math.max(m.fastR || 0, r);
      if (l > 0.01 || r > 0.01) m.heardAt = performance.now();   // about -40 dB: real sound, not hiss or an empty track
    }
  }
  // A steady timer rather than animation frames: frames stop when the output window is hidden or covered
  setInterval(meterLoop, 15);
  function meterReading(el) {
    const m = el && meters.get(el); if (!m) return null;
    if (!m.ok) {
      // No level meter possible: still tell the operator whether sound is coming through.
      let dec = 0; try { dec = el.webkitAudioDecodedByteCount || 0; } catch (e) {}
      if (dec > (m.lastDec || 0) && !el.paused) m.heard = true; m.lastDec = dec;
      return { ok: false, heard: m.heard, muted: el.muted || el.volume === 0 };
    }
    let l = m.peakL, r = m.peakR; if (r === 0 && l > 0) r = l; // mono
    m.peakL = m.peakR = 0;
    return { ok: true, l, r, heard: !!m.heardAt && performance.now() - m.heardAt < 1500, muted: el.muted || el.volume === 0 };   // only while sound is actually coming through
  }

  // ---------- Status ticks back to the operator ----------
  let lastTick = 0;
  // The hidden copy that keeps media playing on this PC while the output is off
  const PREVIEW_ONLY = /[?&]preview=1/.test(location.search);
  function report(extra) {
    const st = {
      media: mediaEl ? { t: mediaEl.currentTime || 0, dur: mediaEl.duration || 0, paused: mediaEl.paused, loop: (mediaEl.__loopMode || (mediaEl.loop ? 'normal' : 'off')) !== 'off', loopMode: mediaEl.__loopMode || (mediaEl.loop ? 'normal' : 'off'), meter: meterReading(mediaEl) } : null,
      slideVideo: slideVideoEl && slideVideoEl.isConnected ? { t: slideVideoEl.currentTime || 0, dur: slideVideoEl.duration || 0, paused: slideVideoEl.paused, loop: (slideVideoEl.__loopMode || (slideVideoEl.loop ? 'normal' : 'off')) !== 'off', loopMode: slideVideoEl.__loopMode || (slideVideoEl.loop ? 'normal' : 'off'), meter: meterReading(slideVideoEl) } : null,
      audio: audioEl.src && current.audioKey ? { t: audioEl.currentTime || 0, dur: audioEl.duration || 0, paused: audioEl.paused, loop: (audioEl.__loopMode || (audioEl.loop ? 'normal' : 'off')) !== 'off', loopMode: audioEl.__loopMode || (audioEl.loop ? 'normal' : 'off'), meter: meterReading(audioEl) } : null
    };
    if (extra) Object.assign(st, extra);
    if (PREVIEW_ONLY) st.previewOnly = true;
    if (bp && bp.send) bp.send(extra && extra.important ? 'output:status' : 'output:statusTick', st);
    if (window.__onStatus) window.__onStatus(st);
  }
  setInterval(() => { if (slideVideoEl && !slideVideoEl.isConnected) slideVideoEl = null; if (mediaEl || current.audioKey || slideVideoEl) report(); }, 120);
  // Sound levels on their own, about 30 times a second, so the meters move smoothly
  const fast = el => { const m = el && meters.get(el); if (!m || !m.ok) return null; let l = m.fastL || 0, r = m.fastR || 0; if (r === 0 && l > 0) r = l; m.fastL = m.fastR = 0; return [Math.round(l * 1000) / 1000, Math.round(r * 1000) / 1000]; };
  setInterval(() => {
    if (!(mediaEl || current.audioKey || slideVideoEl) || !bp || !bp.send) return;
    const lv = { media: fast(mediaEl), slideVideo: slideVideoEl && slideVideoEl.isConnected ? fast(slideVideoEl) : null, audio: current.audioKey ? fast(audioEl) : null };
    if (lv.media || lv.slideVideo || lv.audio) bp.send('output:meter', lv);
  }, 33);

  function applySettings(s) {
    settings = s || {};
    if (window.BPGames) BPGames.reduced = !!settings.reducedMotion;
    const m = settings.mask || {};
    const r = $('root');
    r.style.clipPath = (m.top || m.right || m.bottom || m.left || m.radius) ? `inset(${m.top || 0}px ${m.right || 0}px ${m.bottom || 0}px ${m.left || 0}px round ${m.radius || 0}px)` : '';
  }

  // Wiring
  if (bp && bp.on) {
    bp.on('output:init', d => { mediaBase = d.mediaBase; library = d.library || {}; applySettings(d.settings); paintLogo(null); });
    bp.on('live:set', apply);
    bp.on('output:cmd', cmd);
    bp.on('settings', applySettings);
    bp.on('library', l => { library = l; $('logo').dataset.src = ''; paintLogo(null); });
  }
  // The mouse pointer never shows on the output (Esc on the output closes it).

  window.BPOutput = { apply, cmd, init(d) { mediaBase = d.mediaBase || ''; library = d.library || {}; applySettings(d.settings || {}); paintLogo(null); } };
  paintLogo(null);
})();

// ---- Faint ✕ in the corner: only while the mouse is really moving over the output screen (Esc also closes) ----
(function () {
  const x = document.getElementById('closeX'); if (!x) return;
  if (/[?&]preview=1/.test(location.search)) { x.remove(); return; }
  let t = 0, lastX = null, lastY = null;
  const close = () => { try { window.bp && bp.send && bp.send('output:requestClose'); } catch (e) {} };
  const hide = () => { clearTimeout(t); x.classList.remove('show'); document.body.classList.remove('mouse'); };
  // Full screen: the mouse never shows on the audience screen. Only an output in a window gets the pointer and ✕.
  const windowed = () => window.innerWidth < screen.width - 4 || window.innerHeight < screen.height - 4;
  const show = () => { if (!windowed()) return hide(); x.classList.add('show'); document.body.classList.add('mouse'); clearTimeout(t); t = setTimeout(() => { if (!x.matches(':hover')) hide(); }, 2500); };
  document.addEventListener('mousemove', e => {
    // Chromium also sends "moves" when the picture under a resting cursor changes (videos, animations): ignore those
    if (lastX !== null && Math.abs(e.screenX - lastX) < 2 && Math.abs(e.screenY - lastY) < 2) return;
    lastX = e.screenX; lastY = e.screenY;
    show();
  });
  document.documentElement.addEventListener('mouseleave', hide);
  window.addEventListener('blur', () => { if (!x.matches(':hover')) hide(); });
  x.addEventListener('mouseleave', () => { clearTimeout(t); t = setTimeout(hide, 1200); });
  x.addEventListener('click', e => { e.stopPropagation(); close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();
