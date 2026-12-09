// Live control: what's on screen, moving through slides, clears, audio and the right-hand panel.
(function () {
  const { h, $, toast } = UI;
  const Live = window.Live = {};
  let rev = 0, advanceTimer = null;

  const key = (...a) => a.join('|');

  // Build what the output needs from S.layers and send it.
  Live.push = () => {
    const L = S.layers;
    const payload = {
      campus: S.campus, playlistId: S.playlistId,
      slide: L.slide, media: L.media, audio: L.audio, overlay: L.overlay || null,
      logo: L.logo, black: L.black, test: L.test,
      transition: S.settings.transition || { type: 'cut' }
    };
    if (L.resume) { payload.resume = true; payload.transition = { type: 'cut' }; L.resume = false; }
    bp.call('live:set', payload);
    Live.renderPanel();
    S.emit('live');
    RemoteBridge.push();
  };

  // Universal output: the other PC changed the shared screens. Show the same here (previews, live
  // highlight, next) without sending anything back.
  Live.mirror = p => {
    if (!p) return;
    const L = S.layers;
    L.slide = p.slide || null; L.media = p.media || null; L.audio = p.audio || null; L.overlay = p.overlay || null;
    L.logo = !!p.logo; L.black = !!p.black; L.test = p.test || null;
    clearTimeout(advanceTimer);
    // Which item/slide is that, if it's in this PC's playlist?
    const docId = (p.slide && p.slide.docId) || (p.media && p.media.doc && p.media.doc.id) || null;
    const d = docId && S.docs[docId];
    if (d) {
      const slides = S.slidesOf(d);
      const idx = p.slide ? Math.max(0, slides.findIndex(x => x.id === p.slide.slideId)) : 0;
      const pl = S.playlist(), en = pl && pl.entries.find(e => e.docId === d.id);
      S.live = { entryId: en ? en.id : null, docId: d.id, index: idx };
    } else if (p.slide || p.media) S.live = null;
    Live.renderPanel();
    S.emit('live');
    RemoteBridge.push();
  };
  bp.on('uo:mirror', p => Live.mirror(p));

  // Put slide i of a doc live. entryId may be null (library preview).
  Live.goLive = (entryId, docId, i, opts = {}) => {
    const doc = S.docs[docId] || (Grid.previewDoc && Grid.previewDoc.id === docId ? Grid.previewDoc : null);
    if (!doc) return;
    const slides = S.slidesOf(doc);
    if (i < 0 || i >= slides.length) return;
    // A music playlist: clicking it again while it plays just leaves it playing
    let mpLayer = null;
    if (window.Music && Music.isPlaylist(doc)) {
      if (!opts.trackId && Music.playingDoc() === doc.id) {
        if (entryId && S.selEntryId !== entryId) { S.selEntryId = entryId; S.emit('playlist'); }
        if (S.status && S.status.audio && S.status.audio.paused) Live.audio('play'); // paused: carry on
        return;
      }
      mpLayer = Music.startLayer(doc, opts.trackId); if (!mpLayer) return;
    }
    clearTimeout(advanceTimer);
    S.live = { entryId, docId, index: i };
    if (entryId && S.selEntryId !== entryId) { S.selEntryId = entryId; S.emit('playlist'); }
    rev++;
    const L = S.layers;
    if (doc.overlay) {
      // Overlays (like a scrolling ticker) go on top of whatever is showing, without replacing it.
      const slide = slides[i];
      L.overlay = { key: key('o', doc.id, slide.id, doc.modified || 0, rev), docId: doc.id, name: doc.name, slide: resolveSlide(slide), timerStart: Date.now() };
      return Live.push();
    }
    L.logo = false;
    if (doc.type === 'media') {
      if (mpLayer) L.audio = mpLayer;
      else if (doc.kind === 'audio') {
        L.audio = { key: key('a', doc.id, rev), doc: trimDoc(doc) };
      } else {
        L.media = { key: key('m', doc.id, rev), doc: trimDoc(doc), transition: doc.transition || null };
        L.slide = null;
        if (doc.kind === 'image' && doc.seconds > 0) schedule(doc.seconds);
      }
    } else {
      const slide = slides[i];
      const hasTimer = slide.elements.some(e => e.kind === 'timer');
      L.slide = { key: key('s', doc.id, slide.id, doc.modified || 0, opts.force ? rev : ''), docId: doc.id, slideId: slide.id, slide: resolveSlide(slide), footer: Grid.footerFor(doc, slides, i), transition: slide.transition || doc.transition || null, timerStart: hasTimer ? Date.now() : null };
      if (!slide.background || !slide.background.transparent) L.media = null;
      if (slide.autoAdvance > 0) schedule(slide.autoAdvance);
    }
    Live.push();
    refreshSnapshots();
  };
  // While a slide with a live app window is up, keep its thumbnail picture fresh (every few seconds).
  let snapTimer = null;
  function refreshSnapshots() {
    clearInterval(snapTimer);
    const doc = S.live && S.docs[S.live.docId]; const sl = doc && doc.type !== 'media' && S.slidesOf(doc)[S.live.index];
    const caps = sl ? sl.elements.filter(e => e.kind === 'capture' && e.sourceId) : [];
    if (!caps.length) return;
    const tick = async () => {
      for (const el of caps) {
        const f = await Insert.snapshot(el.sourceId, el.id); if (!f) continue;
        if (el.snapshot !== f) { el.snapshot = f; S.saveDoc(doc, { quiet: true }); }
        document.querySelectorAll('img.bp-snap').forEach(img => { if (img.dataset.source === el.sourceId) img.src = S.mediaUrl(f) + '?t=' + Date.now(); });
      }
    };
    tick(); snapTimer = setInterval(() => { if (!S.live || S.live.docId !== doc.id) return clearInterval(snapTimer); tick(); }, 5000);
  }
  // ---- Live preview = a live picture of the actual output window (wheel spins, picks, videos, websites…) ----
  // Falls back to drawing the slide itself when the output is off or can't be captured.
  let mirrorStream = null, mirrorTry = 0;
  Live.startMirror = async (attempt = 0) => {
    const v = $('#liveMirror'); if (!v) return;
    if (S.settings.mirrorPreview === false) return Live.stopMirror();
    const myTry = ++mirrorTry;
    await new Promise(r => setTimeout(r, attempt ? 700 : 500)); // let the output window appear first
    if (myTry !== mirrorTry || !S.outputOpen) return;
    let id = null; try { id = await bp.call('output:sourceId'); } catch (e) {}
    if (!id) { if (attempt < 4) Live.startMirror(attempt + 1); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 1280, maxHeight: 720, maxFrameRate: 30 } } });
      if (myTry !== mirrorTry || !S.outputOpen) { stream.getTracks().forEach(t => t.stop()); return; }
      Live.stopMirror(true);
      mirrorStream = stream;
      v.srcObject = stream; v.hidden = false; v.play().catch(() => {});
      v.parentElement.classList.add('mirroring');
      stream.getVideoTracks()[0].addEventListener('ended', () => Live.stopMirror());
    } catch (e) { if (attempt < 3) Live.startMirror(attempt + 1); }
  };
  Live.stopMirror = keepTry => {
    if (!keepTry) mirrorTry++;
    const v = $('#liveMirror');
    if (mirrorStream) { mirrorStream.getTracks().forEach(t => t.stop()); mirrorStream = null; }
    if (v) { v.srcObject = null; v.hidden = true; v.parentElement.classList.remove('mirroring'); }
  };
  // ---- Output off: the Live preview shows the hidden copy of the output that keeps running on this PC ----
  // (same moving picture as with an output: wheel spins, game moves, videos, clocks…). Until its first
  // picture arrives, the drawn preview underneath stays as it is.
  let framesOn = false, frameBusy = false, frameNext = null;
  Live.syncFrames = want => {
    want = !!want && S.settings.mirrorPreview !== false;
    if (want === framesOn) return;
    framesOn = want; frameNext = null;
    bp.call('preview:frames', want).catch(() => {});
    if (!want) { const c = $('#liveFrames'); if (c) { c.hidden = true; c.parentElement.classList.remove('framing'); } }
  };
  async function drawFrame(buf) {
    if (!framesOn) return;
    if (frameBusy) { frameNext = buf; return; }   // still drawing the last one: keep only the newest
    frameBusy = true;
    try {
      const c = $('#liveFrames');
      if (c) {
        const bmp = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
        if (framesOn) {
          if (c.width !== bmp.width || c.height !== bmp.height) { c.width = bmp.width; c.height = bmp.height; }
          c.getContext('2d').drawImage(bmp, 0, 0);
          if (c.hidden) { c.hidden = false; c.parentElement.classList.add('framing'); }
        }
        bmp.close && bmp.close();
      }
    } catch (e) {}
    frameBusy = false;
    if (frameNext) { const n = frameNext; frameNext = null; drawFrame(n); }
  }
  bp.on('preview:frame', drawFrame);
  // A move in a game: decide the result here, save it, tell the output to animate it.
  Live.gameOp = async (elId, op, args, confirmText) => {
    const doc = S.live && S.docs[S.live.docId]; if (!doc || doc.type === 'media') return;
    const sl = S.slidesOf(doc)[S.live.index]; const el = sl && sl.elements.find(e => e.id === elId); if (!el) return;
    if (confirmText && !(await UI.confirmBox(confirmText, '', 'Yes'))) return;
    const T = BPGames.TYPES[el.game];
    const info = T.apply(el, op, args || {}) || {};
    if (info.error) {
      if (!info.quiet && !UI.isQuiet()) toast(info.error, 'warn');
      if (info.shake) bp.call('output:cmd', { action: 'game', elId, op, el: JSON.parse(JSON.stringify(el)), info });
      return;
    }
    S.saveDoc(doc, { quiet: true });
    // keep the copy that's live in sync (used if the output restarts)
    const L = S.layers; if (L.slide && L.slide.slide) { const le = L.slide.slide.elements.find(e => e.id === elId); if (le) Object.assign(le, JSON.parse(JSON.stringify(el))); }
    bp.call('output:cmd', { action: 'game', elId, op, el: JSON.parse(JSON.stringify(el)), info });
    if (info.empty) toast('Nothing left to pick — reset to start again');
    if (info.typing) { // letter-by-letter typing: keep the panel as it is (don't disturb the text box)
      const box = document.querySelector('.game-ctl .game-in[data-live]'); if (box && document.activeElement !== box) box.value = el.typing || '';
      if (window.RemoteBridge) RemoteBridge.push();
      return;
    }
    Live.renderPanel();
    if (window.RemoteBridge) RemoteBridge.push();
    const fin = document.querySelector('.game-ctl .game-in:not([disabled])'); if (fin && op === 'guess') fin.focus();
  };
  function trimDoc(d) { return { id: d.id, type: d.type, kind: d.kind, name: d.name, file: d.file, loop: !!d.loop || d.end === 'loop', scale: d.scale, volume: d.volume, inPoint: d.inPoint, outPoint: d.outPoint, end: d.end }; }
  // Tell the output which pictures come next so they're already loaded when you click.
  let lastPreload = '';
  function preloadNext(d, i) {
    const files = [];
    if (d.type === 'media' && d.kind === 'image') files.push(d.file);
    else if (d.type !== 'media') { const sl = S.slidesOf(d)[i]; if (sl) { if (sl.background && sl.background.media) files.push(sl.background.media); (sl.elements || []).forEach(e => { if (e.kind === 'image' && e.src) files.push(e.src); }); } }
    const k = files.join('|'); if (!k || k === lastPreload) return; lastPreload = k;
    bp.call('output:cmd', { action: 'preload', files }).catch(() => {});
  }
  function resolveSlide(s) { return JSON.parse(JSON.stringify(s)); }
  function schedule(sec) { clearTimeout(advanceTimer); advanceTimer = setTimeout(() => Live.next({ auto: true }), sec * 1000); }

  // Next / previous across the whole playlist (looping items stay within themselves).
  Live.step = (dir, opts = {}) => {
    const cues = S.cues();
    const cur = S.live;
    if (!cur) {
      const sel = S.selEntryId && S.entry(S.selEntryId);
      const first = cues.find(c => !sel || sel.type !== 'doc' ? c.entryId === (S.sectionOf(S.selEntryId).entries.find(e => e.type === 'doc') || {}).id : c.entryId === sel.id) || cues[0];
      if (first) Live.goLive(first.entryId, first.docId, first.index);
      return;
    }
    const doc = S.docs[cur.docId];
    if (!cur.entryId) { // library preview: stay inside the doc
      const n = S.slidesOf(doc).length;
      let j = cur.index + dir; if (doc.loop) j = (j + n) % n;
      if (j >= 0 && j < n) Live.goLive(null, doc.id, j);
      return;
    }
    const idx = cues.findIndex(c => c.entryId === cur.entryId && c.index === cur.index);
    if (idx < 0) return;
    const n = S.slidesOf(doc).length;
    if (doc.loop && doc.type !== 'media' && ((dir > 0 && cur.index === n - 1) || (dir < 0 && cur.index === 0)) && opts.auto) {
      return Live.goLive(cur.entryId, doc.id, dir > 0 ? 0 : n - 1);
    }
    const nx = cues[idx + dir];
    if (nx) Live.goLive(nx.entryId, nx.docId, nx.index);
  };
  Live.next = o => Live.step(1, o);
  Live.prev = o => Live.step(-1, o);
  Live.nextCue = () => {
    const cues = S.cues(); const cur = S.live;
    if (!cur) return cues[0];
    const i = cues.findIndex(c => c.entryId === cur.entryId && c.index === cur.index);
    return i >= 0 ? cues[i + 1] : null;
  };

  // ---- Clears ----
  Live.act = a => {
    const L = S.layers;
    if (a === 'clearAll') { clearTimeout(advanceTimer); L.slide = null; L.media = null; L.audio = null; L.overlay = null; L.logo = false; L.test = null; S.live = null; }
    if (a === 'clearOverlay') { L.overlay = null; }
    if (a === 'clearSlide') { clearTimeout(advanceTimer); L.slide = null; if (S.live && S.docs[S.live.docId] && S.docs[S.live.docId].type !== 'media') S.live = null; }
    if (a === 'clearMedia') { L.media = null; }
    if (a === 'clearAudio') { L.audio = null; }
    if (a === 'logo') L.logo = !L.logo;
    if (a === 'black') L.black = !L.black;
    if (a === 'test') L.test = null;
    Live.push();
  };
  Live.test = kind => { S.layers.test = kind || null; Live.push(); };

  // ---- Output events ----
  Live.onStatus = st => {
    if (window.Music) Music.onStatus(st);
    if (st && st.previewOnly) syncPreviewVideos(st);
    S.status = st || {};
    if (st && st.event === 'audioError') { audioError(st); }
    if (st && st.event === 'audioFaded' && S.layers.audio) { S.layers.audio = null; Live.push(); }
    if (st && st.event === 'audioReplaced' && S.layers.audio) { S.layers.audio = null; Live.renderPanel(); RemoteBridge.push(); }
    if (st && st.event === 'ended') {
      if (st.layer === 'media') {
        const d = S.docs[st.docId];
        if (d && d.end === 'next') Live.next({ auto: true });
        else if (d && d.end === 'clear') Live.act('clearMedia');
      } else if (st.layer === 'audio') {
        const d = S.docs[st.docId];
        if (window.Music && Music.ended(st)) { /* the playlist moved on to its next song */ }
        else if (d && d.end === 'next') {
          // play the next audio item in the same section
          const sec = S.sectionOf(S.selEntryId).entries.filter(e => e.type === 'doc' && S.docs[e.docId] && S.docs[e.docId].kind === 'audio');
          const i = sec.findIndex(e => e.docId === d.id);
          const nx = sec[i + 1]; if (nx) Live.goLive(nx.id, nx.docId, 0);
          else { S.layers.audio = null; Live.push(); }
        } else if (!(d && (d.loop || d.end === 'loop'))) { S.layers.audio = null; Live.renderPanel(); RemoteBridge.push(); }
      } else if (st.layer === 'slideVideo') {
        const cur = S.live && S.docs[S.live.docId];
        if (cur) { const s = S.slidesOf(cur)[S.live.index]; if (s && s.advanceOnVideoEnd) Live.next({ auto: true }); }
      }
    }
    if (st && st.event === 'wheel') {
      Live.lastWinner = st.winner;
      const doc = S.live && S.docs[S.live.docId];
      const el = doc && wheelEl(doc);
      if (el && el.removeAfterPick) { el.pending = st.winner; S.saveDoc(doc, { quiet: true }); }
      if (el) { el.lastWinner = st.winner; S.syncWheel(el); }   // linked copies on other slides show the same result
      toast('Picked: ' + st.winner);
      Live.renderPanel(); RemoteBridge.push();
      return;
    }
    renderTransport();
  };
  function wheelEl(doc) { const s = doc && S.slidesOf(doc)[S.live ? S.live.index : 0]; return s && s.elements.find(e => e.kind === 'wheel' || e.kind === 'picker'); }

  Live.spin = () => {
    const doc = S.live && S.docs[S.live.docId];
    const el = doc && wheelEl(doc);
    if (!el) return toast('Put a wheel or name picker live first.');
    // Remove the previous winner now (so the reveal stays on screen until the next spin).
    const hadPending = !!el.pending;
    if (hadPending) { el.removed = [...(el.removed || []), el.pending]; delete el.pending; S.saveDoc(doc, { quiet: true }); S.syncWheel(el); Live.goLive(S.live.entryId, doc.id, S.live.index, { force: true }); }
    const entries = BPRender.wheelEntries(el);
    if (!entries.length) return toast('Everyone has been picked — press Reset.');
    const winner = entries[Math.floor(Math.random() * entries.length)];
    setTimeout(() => bp.call('output:cmd', { action: 'wheel', op: 'spin', elId: el.id, winner }), hadPending ? 400 : 60);
  };
  Live.resetWheel = () => {
    const doc = S.live && S.docs[S.live.docId];
    const el = doc && wheelEl(doc); if (!el) return;
    el.removed = []; delete el.pending; delete el.lastWinner; S.saveDoc(doc, { quiet: true }); S.syncWheel(el);
    bp.call('output:cmd', { action: 'banner', op: 'hide' });
    Live.goLive(S.live.entryId, doc.id, S.live.index, { force: true });
  };
  Live.restartTimer = () => { if (S.live) Live.goLive(S.live.entryId, S.live.docId, S.live.index, { force: true }); };

  Live.media = (op, extra) => bp.call('output:cmd', Object.assign({ action: 'media', op }, extra || {}));
  Live.audio = (op, extra) => bp.call('output:cmd', Object.assign({ action: 'audio', op }, extra || {}));

  // ---- A song that can't play ----
  const WHY = { unsupported: 'this kind of file can’t be played (convert it to MP3)', decode: 'the file is damaged or in a format that can’t be played (convert it to MP3)', missing: 'the file is missing', NotAllowedError: 'the computer blocked the sound', error: 'it couldn’t be played' };
  function audioError(st) {
    const a = S.layers.audio; if (!a || a.doc.id !== st.docId) return;
    if (window.Music && a.playlist && Music.trackFailed(st)) return;
    toast('Can’t play “' + a.doc.name + '”: ' + (WHY[st.why] || WHY.error), 'warn');
  }

  // ---- Preview while the output is off ----
  function pvOpts(o, live) {
    if (!live) return o;
    return Object.assign(o, { live: true, muted: true, onVideo: (v, el) => { v.__pv = el && el.file ? 'media' : 'slide'; v.muted = true; v.autoplay = true; v.play().catch(() => {}); } });
  }
  function syncPreviewVideos(st) {
    const pv = $('#livePreview'); if (!pv || !pv.__pvLive) return;
    const vids = [...pv.querySelectorAll('video')];
    for (const [role, s] of [['media', st.media], ['slide', st.slideVideo]]) {
      const v = s && vids.find(x => x.__pv === role); if (!v || v.readyState < 1) continue;
      if (Math.abs((v.currentTime || 0) - (s.t || 0)) > 0.5) { try { v.currentTime = s.t || 0; } catch (e) {} }
      if (s.paused && !v.paused) v.pause(); else if (!s.paused && v.paused) v.play().catch(() => {});
    }
  }

  // No output anywhere (this PC's output off, no other PC showing it): a faint cross over the preview
  Live.paintOff = () => {
    const box = document.querySelector('#livePreview') && document.querySelector('#livePreview').parentElement; if (!box) return;
    const st = window.UO && UO.state, remote = !!(st && st.connected && st.name && !st.ended && st.remoteOpen !== false);
    const off = !S.outputOpen && !remote;
    box.classList.toggle('out-off', off);
    // A small "No output" label beside the Live heading above the preview
    for (const head of document.querySelectorAll('.rp-sec[data-sec="live"] .rp-head, .preview-wrap .preview-label')) {
      let tag = head.querySelector('.out-off-tag');
      if (!tag) { tag = document.createElement('span'); tag.className = 'out-off-tag'; tag.textContent = 'No output'; head.appendChild(tag); }
      tag.title = 'Nothing you put live is showing on a screen. Turn it on with the Output button at the top.';
      tag.hidden = !off;
    }
  };
  // ---- Right panel ----
  Live.renderPanel = () => {
    const L = S.layers;
    const pv = $('#livePreview');
    // Only redraw the previews when what they show actually changed (no flicker, much less work)
    let liveSig = '';
    // Output off but media still playing on this PC: the preview plays too (silently), kept in step with what's playing
    const pvLive = !S.outputOpen && !!S.previewOut;
    if (pv) pv.parentElement.classList.toggle('preview-only', pvLive);
    Live.syncFrames(pvLive);
    Live.paintOff();
    try { liveSig = JSON.stringify([pvLive ? 'pv' : '', L.test || '', L.slide ? [L.slide.slide, L.slide.footer] : 0, L.media ? [L.media.doc.id, L.media.doc.modified || 0] : 0, L.overlay ? L.overlay.slide : 0, L.slide || L.media || L.test ? '' : [S.campus, S.library.logo, (S.campusObj && S.campusObj() || {}).logo]]); } catch (e) { liveSig = String(Math.random()); }
    if (pv && pv.__sig === liveSig) {
      pv.classList.toggle('black', !!L.black);
      pv.classList.toggle('logo', !!L.logo);
    } else if (pv) {
      pv.__sig = liveSig;
      pv.__pvLive = pvLive;
      if (L.test) { pv.innerHTML = '<div class="pv-msg">Test pattern: ' + L.test + '</div>'; }
      else if (L.slide) BPRender.render(pv, { slide: L.slide.slide, footer: L.slide.footer }, pvOpts({ mediaUrl: S.mediaUrl }, pvLive));
      else if (L.media) BPRender.render(pv, { doc: L.media.doc }, pvOpts({ mediaUrl: S.mediaUrl, thumbUrl: S.thumbUrl }, pvLive));
      else renderLogo(pv);
      // Overlay (ticker etc.) drawn on top of the preview.
      if (L.overlay) {
        const ov = h('div.pv-overlay'); pv.appendChild(ov);
        const st = BPRender.render(ov, { slide: Object.assign({}, L.overlay.slide, { background: { color: 'transparent' } }) }, { mediaUrl: S.mediaUrl, live: true });
        st.style.background = 'transparent';
      }
      pv.classList.toggle('black', !!L.black);
      pv.classList.toggle('logo', !!L.logo);
    }
    $('#logoBtn') && $('#logoBtn').classList.toggle('on', !!L.logo);
    if (window.Music) Music.paintNow();
    // Light up the clear buttons for whatever is actually showing or playing, so it's clear what there is to clear
    const lit = { clearSlide: !!L.slide, clearMedia: !!L.media, clearAudio: !!L.audio };
    lit.clearAll = !!(L.slide || L.media || L.audio || L.overlay || L.test || L.black);
    for (const [act, on] of Object.entries(lit)) { const b = document.querySelector('[data-act="' + act + '"]'); if (b && b.classList.contains('active') !== on) b.classList.toggle('active', on); }
    $('#blackBtn') && $('#blackBtn').classList.toggle('on', !!L.black);
    // Next
    const np = $('#nextPreview');
    if (np) {
      const nx = Live.nextCue();
      const d = nx && S.docs[nx.docId];
      const sig = d ? d.id + '|' + (d.modified || 0) + '|' + nx.index : 'end';
      if (np.__sig !== sig) {
        np.__sig = sig;
        if (d) { BPRender.render(np, { slide: d.type === 'media' ? null : S.slidesOf(d)[nx.index], doc: d.type === 'media' ? d : null }, { mediaUrl: S.mediaUrl, thumbUrl: S.thumbUrl }); preloadNext(d, nx.index); }
        else np.innerHTML = '<div class="pv-msg">End of playlist</div>';
      }
    }
    // Notes: what's happening now, and what the next slide needs (so you can get ready).
    const notes = $('#notes');
    if (notes) {
      notes.innerHTML = '';
      const d = S.live && S.docs[S.live.docId];
      const s = d && S.slidesOf(d)[S.live.index];
      const sec = S.live && S.live.entryId ? S.sectionOf(S.live.entryId).header : null;
      const nowText = [sec && sec.note ? sec.name + ': ' + sec.note : '', s && s.notes ? s.notes : ''].filter(Boolean).join('\n');
      const nx = Live.nextCue();
      const nd = nx && S.docs[nx.docId];
      const ns = nd && S.slidesOf(nd)[nx.index];
      const nsec = nx && nx.entryId ? S.sectionOf(nx.entryId).header : null;
      const nextNew = nsec && (!sec || nsec.id !== sec.id) && nsec.note ? nsec.name + ': ' + nsec.note : '';
      const nextText = [nextNew, ns && ns.notes ? ns.notes : ''].filter(Boolean).join('\n');
      const nn = $('#nextNotes');
      if (nn) {
        // Separate places: this slide's notes in Notes, the next slide's beside its preview
        notes.appendChild(h('div.note-text' + (nowText ? '' : '.empty'), null, nowText || 'No notes for this slide'));
        nn.innerHTML = ''; nn.appendChild(h('div.note-text' + (nextText ? '' : '.empty'), null, nextText || (nd ? 'No notes' : '')));
      } else {
        notes.appendChild(h('div.note-block.now' + (nowText ? '' : '.empty'), null, h('span.note-tag', null, 'Now'), h('span.note-text', null, nowText || 'No notes')));
        if (nextText) notes.appendChild(h('div.note-block.next', null, h('span.note-tag', null, 'Next'), h('span.note-text', null, nextText)));
      }
    }
    renderExtras();
    renderTransport();
  };
  function renderLogo(pv) {
    const c = S.campusObj();
    const f = (c && c.logo) || S.library.logo;
    pv.innerHTML = '';
    if (f) pv.appendChild(h('img.pv-logo', { src: S.mediaUrl(f) }));
    else pv.appendChild(h('div.pv-msg.pv-nologo', null, h('span', null, 'Screens are black — no logo set'), h('button.btn.small', { onclick: () => Settings.open('workspaces', 'list') }, 'Add a logo…')));
  }

  function renderExtras() {
    const box = $('#liveExtras'); if (!box) return;
    // keep anything half-typed in a game's text box across re-renders
    const keep = [...box.querySelectorAll('.game-in')].map(i => ({ v: i.value, f: document.activeElement === i, p: i.placeholder.split(' (')[0] }));
    box.innerHTML = '';
    setTimeout(() => { if (!keep.length) return; const ins = [...box.querySelectorAll('.game-in')]; keep.forEach((k, n) => { const i = ins[n]; if (!i) return; if (k.v && !i.dataset.live) i.value = k.v; if (k.f && !i.disabled) { i.focus(); i.setSelectionRange && i.setSelectionRange(i.value.length, i.value.length); } }); });
    const doc = S.live && S.docs[S.live.docId];
    const slide = doc && doc.type !== 'media' ? S.slidesOf(doc)[S.live.index] : null;
    if (S.layers.overlay) {
      box.appendChild(h('div.extra-row.overlay-row', null, UI.icon('layers', 14), h('span.grow', null, 'On top: ' + S.layers.overlay.name), h('button.btn.small', { onclick: () => Live.act('clearOverlay') }, 'Take off')));
    }
    // Game controls (scoreboard, dice, quiz…)
    for (const gel of (slide ? slide.elements.filter(e => e.kind === 'game' && BPGames.TYPES[e.game]) : [])) {
      const T = BPGames.TYPES[gel.game];
      const wrap = h('div.game-ctl', null, h('div.game-ctl-head', null, UI.icon(T.icon, 14), h('span', null, T.name)));
      for (const row of T.controls(gel)) {
        if (!row.label && row.value === undefined && !(row.buttons || []).length && !row.input) continue;
        const r = h('div.game-row' + (row.compact ? '.compact' : '') + (row.grid3 ? '.grid3' : '') + (row.set ? '.counter' : ''), null, row.label ? h('span.game-lbl', row.color ? { style: { '--c': row.color } } : null, row.label) : null, row.value !== undefined ? (row.set
          ? h('button.game-val.settable', { title: 'Click to type an exact number', onclick: async () => { const v = await UI.ask('Set ' + (row.label || 'value'), String(row.value), { ok: 'Set' }); if (v === null || v === '' || isNaN(+v)) return; const d = Math.round(+v) - (+row.value || 0); if (d) Live.gameOp(gel.id, row.set.op, Object.assign({}, row.set.args, { [row.set.key]: d })); } }, String(row.value))
          : h('span.game-val', null, String(row.value))) : null);
        // Buttons beside a label stay together, so on a narrow panel they move to the next line as a group
        const grp = row.set ? h('span.game-steps') : row.label && !row.compact && !row.grid3 && (row.buttons || []).length > 1 ? h('span.game-btns') : r; if (grp !== r) r.appendChild(grp);
        for (const b of row.buttons || []) grp.appendChild(h('button.btn' + (b.primary ? '.primary' : '') + (b.big ? '.big' : '.small'), { disabled: !!b.disabled, onclick: () => Live.gameOp(gel.id, b.op, b.args, b.confirm) }, b.label));
        if (row.input) {
          const I = row.input, inp = h('input.input.game-in', { placeholder: I.placeholder || '', disabled: !!I.disabled, maxlength: I.len || 40, type: I.secret ? 'password' : 'text', autocomplete: 'off', spellcheck: 'false', 'data-live': I.liveOp ? '1' : null });
          if (I.value) inp.value = I.value;
          if (I.liveOp) inp.addEventListener('input', () => { inp.value = inp.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, I.len || 40); Live.gameOp(gel.id, I.liveOp, { text: inp.value }); });
          const go = () => { const v = inp.value.trim(); if (!v) return; if (I.len && v.length !== I.len) { Live.gameOp(gel.id, I.op, { text: v }); return; } inp.value = ''; Live.gameOp(gel.id, I.op, { text: v }); };
          inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); });
          r.classList.add('has-in'); r.append(inp, h('button.btn.small.primary', { disabled: !!I.disabled, onclick: go }, I.button || 'Go'));
        }
        wrap.appendChild(r);
      }
      if (wrap.children.length === 1) wrap.appendChild(h('div.muted.game-none', null, 'Nothing to control — it updates by itself.'));
      box.appendChild(wrap);
    }
    const wel = slide && slide.elements.find(e => e.kind === 'wheel' || e.kind === 'picker');
    if (wel) {
      const isPicker = wel.kind === 'picker';
      const left = BPRender.wheelEntries(wel).length - (wel.pending ? 1 : 0);
      box.appendChild(h('div.extra-row', null,
        h('button.btn.primary.big', { onclick: Live.spin, title: isPicker ? 'Pick a name' : 'Spin the wheel' }, UI.icon(isPicker ? 'shuffle' : 'wheel', 18), isPicker ? ' Pick' : ' Spin'),
        h('button.btn', { onclick: Live.resetWheel, title: 'Put everyone back' }, 'Reset'),
        Live.lastWinner ? h('button.btn', { onclick: () => bp.call('output:cmd', { action: 'banner', op: 'hide' }), title: 'Hide the result card' }, 'Hide result') : null,
        Live.lastWinner && Object.keys(wel.winSounds || {}).length ? h('button.btn', { onclick: () => bp.call('output:cmd', { action: 'winsound', op: 'stop' }), title: 'Fade out the winner sound' }, UI.icon('stop', 12), ' Stop sound') : null,
        h('span.muted', null, left + ' left' + (Live.lastWinner ? ' · last: ' + Live.lastWinner : ''))));
    }
    if (slide && slide.elements.some(e => e.kind === 'timer' && e.mode !== 'clock')) box.appendChild(h('div.extra-row', null, h('button.btn', { onclick: Live.restartTimer }, UI.icon('back10', 14), ' Restart timer')));
    if (slide && slide.elements.some(e => e.kind === 'web')) box.appendChild(h('div.extra-row', null, h('button.btn', { onclick: () => { const w = slide.elements.find(e => e.kind === 'web'); bp.call('web:login', w.url); } }, 'Open site to sign in / interact')));
  }

  // ---- Transport: play / pause / scrub for the live video and music, with sound meters ----
  // Built once per item and then only updated, so buttons and the scrub bar stay usable while playing.
  const tpCache = {}, tpSeen = {};
  // Smooth meters and progress: the output reports ~30 times a second (levels) and ~8 times a second (time);
  // the card animates at the screen's frame rate in between.
  const SCRUB_MAX = 10000;
  // -54..0 dB -> 0..1; anything quieter than about -48 dB (hiss, an empty audio track) shows as nothing
  const dbPct = v => v < 0.004 ? 0 : Math.max(0, Math.min(1, (20 * Math.log10(v) + 54) / 54));
  function tpCard(layer, label, doc) {
    const key = layer + ':' + doc.id;
    if (tpCache[layer] && tpCache[layer].key === key) return tpCache[layer];
    const send = (op, extra) => bp.call('output:cmd', Object.assign({ action: layer, op }, extra || {}));
    const c = { key, layer, info: null, dragging: false, lv: [0, 0], shown: [0, 0], hold: [0, 0], holdAt: [0, 0] };
    c.play = h('button.tp-play', { title: 'Play / pause', onclick: () => send('toggle') }, UI.icon('pause', 20));
    c.scrub = h('input.scrub', { type: 'range', min: 0, max: SCRUB_MAX, value: 0, step: 1, title: 'Drag to move through' });
    c.scrub.addEventListener('pointerdown', () => { c.dragging = true; });
    c.scrub.addEventListener('input', () => { if (c.info && c.info.dur) c.elapsed.textContent = UI.fmtTime(c.scrub.value / SCRUB_MAX * c.info.dur); });
    c.scrub.addEventListener('change', () => { c.dragging = false; if (c.info && c.info.dur) { const t = c.scrub.value / SCRUB_MAX * c.info.dur; send('seek', { t }); c.info.t = t; c.info.at = performance.now(); } });
    c.elapsed = h('span.tp-elapsed', null, '0:00'); c.remain = h('span.tp-remain', null, '');
    // The coloured bar is clipped to the level (no cover on top, so nothing shows at the edges when it's silent)
    const bar = () => { const fill = h('i.tp-fill'), peak = h('s.tp-peak'); fill.style.clipPath = 'inset(0 100% 0 0)'; return { el: h('div.tp-mbar', null, fill, peak), fill, peak }; };
    c.mL = bar(); c.mR = bar();
    c.sound = h('span.tp-sound', null, '');
    const vol = h('input.tp-vol', { type: 'range', min: 0, max: 100, value: Math.round((doc.volume !== undefined ? doc.volume : 1) * 100), title: 'Volume' });
    vol.addEventListener('input', () => send('volume', { value: vol.value / 100 }));
    const mp = layer === 'audio' && doc.playlistId && window.Music ? Music.controls() : null;
    const ib = (icon, title, fn, cls) => h('button.tp-btn' + (cls || ''), { title, onclick: fn }, UI.icon(icon, 16));
    c.loopBtn = ib('loop', 'Loop on / off · right-click for the loop type', () => { const on = !(c.info && c.info.loop); setLoop(on ? (c.loopMode || 'normal') : 'off'); }, '.tp-loop');
    c.loopBtn.appendChild(c.loopTag = h('span.tp-looptag', null, ''));
    c.el = h('div.tp-card' + (mp ? '.mp-card' : ''), null,
      h('div.tp-top', null, h('span.tp-label', null, mp ? 'Playlist' : label), h('span.tp-name', { title: doc.name }, doc.name), c.sound),
      mp,
      h('div.tp-row.tp-scrubrow', null, c.elapsed, c.scrub, c.remain),
      h('div.tp-row.tp-ctrls', null,
        h('div.tp-side', null, mp ? null : ib('skipBack', 'Back to the start', () => send('restart'))),
        h('div.tp-mid', null, ib('back10', 'Back 10 seconds', () => send('skip', { by: -10 })), c.play, ib('fwd10', 'Forward 10 seconds', () => send('skip', { by: 10 }))),
        h('div.tp-side.tp-end', null, c.loopBtn)),
      h('div.tp-row.tp-volrow', null,
        h('span.tp-volic', null, UI.icon('volumeLow', 15)), vol,
        layer === 'audio' ? h('button.btn.small.tp-fade', { title: 'Fade out over 3 seconds', onclick: () => Live.audio('fadeOut', { seconds: 3 }) }, 'Fade out') : null),
      h('div.tp-meter', { title: 'Sound level (left / right)' }, c.mL.el, c.mR.el));
    // Loop type: off / normal / soft. Saved on the item so it plays the same way next time.
    const setLoop = mode => { if (mode !== 'off') c.loopMode = mode; Live.setLoop(layer, mode); };
    c.loopBtn.addEventListener('contextmenu', e => {
      e.preventDefault();
      const cur = c.info && c.info.loop ? (c.info.loopMode || 'normal') : 'off';
      UI.menu(e.clientX, e.clientY, [{ label: 'Loop type', disabled: true }, ...Live.loopMenu(cur, setLoop)]);
    });
    c.loopMode = doc.loopMode === 'soft' ? 'soft' : 'normal';
    tpCache[layer] = c;
    startAnim();
    return c;
  }
  function tpUpdate(c, info) {
    const prev = c.info;
    c.info = info;
    if (!info) return;
    info.at = performance.now(); c.infoAt = info.at;
    // Don't let small timing jitter make the time jump backwards
    if (prev && !info.paused && !prev.paused && prev.dur === info.dur) { const guess = prev.t + (info.at - prev.at) / 1000; if (info.t < guess && guess - info.t < 0.25) info.t = guess; }
    if (c.wasPaused !== !!info.paused) { c.wasPaused = !!info.paused; c.play.innerHTML = ''; c.play.appendChild(UI.icon(info.paused ? 'play' : 'pause', 20)); c.play.classList.toggle('paused', !!info.paused); }
    if (c.loopBtn.classList.contains('on') !== !!info.loop) c.loopBtn.classList.toggle('on', !!info.loop);
    const tag = info.loop && info.loopMode === 'soft' ? 'soft' : ''; if (info.loop && info.loopMode) c.loopMode = info.loopMode; if (c.loopTag.textContent !== tag) c.loopTag.textContent = tag;
    const m = info.meter;
    // Levels come in faster on their own channel; the status levels are the fallback
    if (m && m.ok && performance.now() - (c.fastAt || 0) > 300) c.lv = [m.l || 0, m.r || 0];
    if (!(m && m.ok) && performance.now() - (c.fastAt || 0) > 300) c.lv = [0, 0];
    // Sound label: once sound is heard it stays "Sound" for a few seconds (quiet moments don't make it flicker)
    if (m && m.heard) c.heardAt = Date.now();
    const heard = !!(c.heardAt && Date.now() - c.heardAt < 4000);
    let snd;
    if (m && m.muted) snd = ['Muted', 'muted'];
    else if (heard) snd = ['Sound', 'on'];
    else if (m && m.ok) snd = [info.paused ? '' : 'No sound yet', 'off'];
    else snd = ['', 'off'];
    if (c.sndState !== snd.join()) { c.sndState = snd.join(); c.sound.innerHTML = ''; if (snd[0]) c.sound.append(UI.icon(snd[1] === 'muted' ? 'mute' : 'volume', 13), ' ' + snd[0]); c.sound.className = 'tp-sound ' + snd[1]; }
  }
  bp.on && bp.on('output:meter', lv => { for (const k of ['media', 'slideVideo', 'audio']) { const c = tpCache[k]; if (c && lv[k]) { c.lv = lv[k]; c.fastAt = performance.now(); } } });
  // One animation loop for every card: progress, time and meters
  let animOn = false, lastFrame = 0;
  function startAnim() { if (!animOn) { animOn = true; lastFrame = performance.now(); requestAnimationFrame(frame); } }
  function frame(now) {
    const cards = Object.values(tpCache);
    if (!cards.length) { animOn = false; return; }
    const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
    for (const c of cards) {
      if (!c.el.isConnected) continue;
      const info = c.info;
      if (info && info.dur) {
        const t = info.paused ? info.t : Math.min(info.dur, info.t + (now - info.at) / 1000);
        if (!c.dragging) {
          const v = Math.round(t / info.dur * SCRUB_MAX); if (+c.scrub.value !== v) c.scrub.value = v;
          const e = UI.fmtTime(t); if (c.elapsed.textContent !== e) c.elapsed.textContent = e;
        }
        const r = '−' + UI.fmtTime(Math.max(0, info.dur - t)); if (c.remain.textContent !== r) c.remain.textContent = r;
      } else if (c.remain.textContent) c.remain.textContent = '';
      // Meters: jump up straight away, fall back smoothly; a peak mark holds for a moment
      // Nothing new from the output for a moment (stopped, paused, ended) means silence: the meters go blank
      const stale = !c.fastAt || now - c.fastAt > 250, quiet = !c.infoAt || now - c.infoAt > 400;
      if (stale && (quiet || !(info && info.meter && info.meter.ok))) c.lv = [0, 0];
      [c.mL, c.mR].forEach((b, i) => {
        const target = (info && info.paused) || (stale && quiet) ? 0 : dbPct(c.lv[i] || 0);
        if (target === 0 && (info && info.paused)) { c.hold[i] = 0; }
        let v = c.shown[i];
        v = target > v ? target : Math.max(target, v - dt * 1.6);   // up at once, down quickly (about 85 dB a second)
        c.shown[i] = v;
        if (v >= c.hold[i] || now - c.holdAt[i] > 1200) { if (v >= c.hold[i]) { c.hold[i] = v; c.holdAt[i] = now; } else c.hold[i] = Math.max(v, c.hold[i] - dt * 0.6); }
        const sx = (1 - v).toFixed(3);
        if (b.sx !== sx) { b.sx = sx; b.fill.style.clipPath = v < 0.005 ? 'inset(0 100% 0 0)' : 'inset(0 ' + (sx * 100).toFixed(1) + '% 0 0)'; }
        const hx = (c.hold[i] * 100).toFixed(1);
        if (b.hx !== hx) { b.hx = hx; b.peak.style.left = 'calc(' + hx + '% - 2px)'; b.peak.style.opacity = c.hold[i] > 0.02 ? '1' : '0'; }
      });
    }
    requestAnimationFrame(frame);
  }
  let idleEl = null;
  function idleCard() {
    if (idleEl) return idleEl;
    const c = tpCard('idle', 'Video / music', { id: 'idle', name: 'Nothing playing', volume: 1 });
    delete tpCache.idle;
    c.el.classList.add('tp-idle');
    c.el.querySelectorAll('button, input').forEach(x => { x.disabled = true; x.tabIndex = -1; });
    c.el.title = 'Play a video or song and its controls light up here';
    c.remain.textContent = ''; c.play.innerHTML = ''; c.play.appendChild(UI.icon('play', 20));
    return (idleEl = c.el);
  }
  function renderTransport() {
    const box = $('#transport'); if (!box) return;
    const L = S.layers, st = S.status || {};
    const want = [];
    if (L.media && L.media.doc.kind === 'video') want.push(['media', 'Video', L.media.doc, st.media]);
    if (st.slideVideo && L.slide) {
      const ldoc = S.live && S.docs[S.live.docId];
      const sv = ldoc && (S.slidesOf(ldoc)[S.live.index] || {}).elements;
      const vel = sv && sv.find(e => e.kind === 'video');
      if (vel) want.push(['slideVideo', 'Video', { id: ldoc.id + ':' + S.live.index, name: (vel.src || '').split(/[\\/]/).pop().replace(/^[0-9a-f]{8,}[-_]?/, '') || 'Video on slide', volume: 1 }, st.slideVideo]);
    }
    if (L.audio) want.push(['audio', 'Music', L.audio.doc, st.audio]);
    // A video on a slide reports itself only while it's playing; keep its card for a moment through gaps (no flicker)
    const now = Date.now();
    for (const w of want) tpSeen[w[0]] = now;
    if (!want.some(w => w[0] === 'slideVideo') && tpCache.slideVideo && L.slide && now - (tpSeen.slideVideo || 0) < 1500) want.splice(L.media ? 1 : 0, 0, ['slideVideo', 'Video', null, null]);
    const cards = want.map(([layer, label, doc, info]) => { const c = doc ? tpCard(layer, label, doc) : tpCache[layer]; if (info) tpUpdate(c, info); return c.el; });
    for (const k of ['media', 'slideVideo', 'audio']) if (!want.some(w => w[0] === k)) delete tpCache[k];
    // Nothing playing: the same controls stay where they are, greyed out, so the panel never changes shape
    if (!cards.length) cards.push(idleCard());
    if (cards.length !== box.children.length || cards.some((c, i) => box.children[i] !== c)) { box.innerHTML = ''; cards.forEach(c => box.appendChild(c)); }
  }
  Live.renderTransport = renderTransport;

  // ---- Loop settings: saved on the item (or the video on the slide), so it loops the same way every time it goes live ----
  const loopOf = o => o && (o.loop || o.end === 'loop') ? (o.loopMode === 'soft' ? 'soft' : 'normal') : 'off';
  Live.loopModeOf = loopOf;
  Live.loopMenu = (cur, set) => [
    { label: 'Off', checked: cur === 'off', onClick: () => set('off') },
    { label: 'Normal loop', hint: 'straight back to the start', checked: cur === 'normal', onClick: () => set('normal') },
    { label: 'Soft loop', hint: 'fades out, then in', checked: cur === 'soft', onClick: () => set('soft') }];
  Live.saveLoop = (o, mode) => { o.loop = mode !== 'off'; if (mode !== 'off') o.loopMode = mode; if (o.end === 'loop' && mode === 'off') o.end = 'stop'; };
  const loopToast = mode => toast(mode === 'off' ? 'Loop off' : mode === 'soft' ? 'Soft loop: fades out at the end and back in from the start' : 'Loop: goes straight back to the start');
  const sendLoop = (layer, mode) => bp.call('output:cmd', { action: layer, op: 'loop', value: mode !== 'off', mode: mode === 'off' ? undefined : mode });
  // The video element on a slide (and the copy that's live, if it is)
  const slideVideoOf = slide => slide && (slide.elements || []).find(e => e.kind === 'video');
  // Change the loop for what's live on a layer (transport button / right-click)
  Live.setLoop = (layer, mode) => {
    const L = S.layers;
    if (layer === 'audio' && L.audio && L.audio.playlist && window.Music) { const pl = S.docs[L.audio.playlist.docId]; if (pl) Music.setRepeat(pl, mode === 'off' ? 'all' : 'one'); return toast(mode === 'off' ? 'Repeat this song: off' : 'Repeating this song'); }
    sendLoop(layer, mode);
    if (layer === 'media' || layer === 'audio') {
      const live = L[layer]; const d = live && S.docs[live.doc.id];
      if (live) Live.saveLoop(live.doc, mode);
      if (d && d.type === 'media') { Live.saveLoop(d, mode); S.saveDoc(d, { quiet: true }); }
    } else if (layer === 'slideVideo') {
      const d = S.live && S.docs[S.live.docId];
      const el = d && slideVideoOf(S.slidesOf(d)[S.live.index]);
      if (el) { Live.saveLoop(el, mode); S.saveDoc(d, { quiet: true }); }
      const liveEl = L.slide && slideVideoOf(L.slide.slide); if (liveEl) Live.saveLoop(liveEl, mode);
    }
    loopToast(mode);
    S.emit('grid'); // the loop badge on the slide
  };

  Live.forgetCard = layer => { delete tpCache[layer]; };

  // ---- Keyboard ----
  const DEFAULT_KEYS = {
    next: ['ArrowRight', 'ArrowDown', 'PageDown', ' '], prev: ['ArrowLeft', 'ArrowUp', 'PageUp'],
    clearAll: ['F1'], clearSlide: ['F2'], clearMedia: ['F3'], clearAudio: ['F4'], logo: ['F5'],
    black: ['b', '.'], search: ['Ctrl+f', 'Ctrl+k'], edit: ['Ctrl+e'], settings: ['Ctrl+,'],
    output: ['Ctrl+o'], zoomIn: ['Ctrl+=', 'Ctrl++'], zoomOut: ['Ctrl+-', 'Ctrl+_'], zoomReset: ['Ctrl+0'], help: ['?', 'F12']
  };
  Live.KEY_LABELS = { next: 'Next slide', prev: 'Previous slide', clearAll: 'Clear all (to logo)', clearSlide: 'Clear slide', clearMedia: 'Clear media', clearAudio: 'Clear audio', logo: 'Logo', black: 'Fade to black', search: 'Search / commands', edit: 'Edit selected item', settings: 'Settings', output: 'Show / hide output', zoomIn: 'Bigger slides', zoomOut: 'Smaller slides', zoomReset: 'Normal slide size', help: 'Keyboard shortcuts' };
  Live.keymap = () => Object.assign({}, DEFAULT_KEYS, S.settings.keymap || {});
  Live.DEFAULT_KEYS = DEFAULT_KEYS;
  Live.keyName = e => (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey && e.key.length > 1 ? 'Shift+' : '') + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  Live.run = action => {
    switch (action) {
      case 'next': return Live.next();
      case 'prev': return Live.prev();
      case 'search': return Search.open();
      case 'edit': { const e = S.entry(S.selEntryId); if (e && e.type === 'doc') Editor.open(e.docId); return; }
      case 'zoomIn': return Grid.zoom(1);
      case 'zoomOut': return Grid.zoom(-1);
      case 'zoomReset': return Grid.zoom(0);
      case 'help': return App.shortcuts();
      case 'settings': return Settings.open();
      case 'output': return App.toggleOutput();
      default: return Live.act(action);
    }
  };
  document.addEventListener('keydown', e => {
    if ($('#app').hidden) return;
    if (e.key === 'Escape') { if (UI.closeTopModal()) e.preventDefault(); return; }
    if (UI.modalOpen() || Editor.isOpen()) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const name = Live.keyName(e);
    const km = Live.keymap();
    delete km.spin; // old shortcut, no longer used
    for (const action in km) if ((km[action] || []).includes(name)) { e.preventDefault(); Live.run(action); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); Select.deleteKey(); }
  });

  S.on('notes', () => Live.renderPanel());
  S.on('campus', () => Live.renderPanel());
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.clears [data-act]').forEach(b => b.addEventListener('click', () => Live.act(b.dataset.act)));
  });
})();
