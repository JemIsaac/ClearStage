// Music playlist: a folder of songs as one tile. Click it to play; skip, shuffle and repeat from the
// controls on the right; double-click it for the full list (tick songs, drag to reorder, sort, add more).
// Songs play one at a time on the Music (audio) layer, so Clear Audio, fades and the sound meters all just work.
(function () {
  const { h, $, toast, menu } = UI;
  const M = BPModel;
  const Music = window.Music = {};

  Music.isPlaylist = d => !!d && d.type === 'media' && d.kind === 'playlist';
  Music.newDoc = (name, tracks, extra) => Object.assign(M.newMediaDoc('', name || 'Playlist', 'playlist'), { tracks: tracks || [], shuffle: false, repeat: 'all' }, extra || {});
  const isAudio = p => M.kindOf(p) === 'audio';
  const songName = p => String(p).split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  const fmt = s => UI.fmtTime(s || 0);
  const enabled = d => (d.tracks || []).filter(t => !t.off && t.file);
  const playable = d => enabled(d).filter(t => !t.bad);

  // ---- Making playlists ----
  // Copies the songs in (never moves or links the originals) and returns the new playlist doc (not saved yet).
  Music.fromFiles = async (paths, name) => {
    const audio = paths.filter(isAudio);
    if (!audio.length) { toast('No music files found there.', 'warn'); return null; }
    const docs = await Importer.importPaths(audio, { scope: 'playlist', noSave: true, progressTitle: 'Adding songs to “' + (name || 'Playlist') + '”' });
    const tracks = docs.filter(d => d.kind === 'audio').map(d => ({ id: M.uid('t'), file: d.file, name: d.name, dur: 0 }));
    const doc = Music.newDoc(name || (tracks.length === 1 ? tracks[0].name : 'Playlist'), tracks);
    probe(doc);
    return doc;
  };
  // Song lengths, worked out in the background
  // Song lengths (and whether each one can actually play), checked in the background a few at a time
  const probing = new Set();
  function probe(doc) {
    const todo = (doc.tracks || []).filter(t => (!t.dur || t.bad === undefined) && t.file && !probing.has(t.id));
    if (!todo.length) return;
    todo.forEach(t => probing.add(t.id));
    let i = 0, active = 0, dirty = false;
    const finish = () => { if (dirty && S.docs[doc.id]) { S.saveDoc(doc, { quiet: true }); paintOpen(); S.emit('grid'); } };
    const pump = () => {
      while (active < 4 && i < todo.length) {
        const t = todo[i++]; active++;
        const a = new Audio(); a.preload = 'metadata';
        const done = () => { a.removeAttribute('src'); a.load(); probing.delete(t.id); active--; dirty = true; if (i >= todo.length && !active) finish(); else pump(); };
        a.addEventListener('loadedmetadata', () => { if (isFinite(a.duration)) t.dur = a.duration; t.bad = false; done(); }, { once: true });
        a.addEventListener('error', () => { const c = a.error ? a.error.code : 0; t.bad = c === 2 ? 'missing' : c === 3 ? 'decode' : 'unsupported'; done(); }, { once: true });
        a.src = S.mediaUrl(t.file);
      }
    };
    pump();
  }
  Music.probe = probe;
  // Add songs to an existing playlist
  Music.addFiles = async (doc, paths) => {
    const audio = paths.filter(isAudio);
    if (!audio.length) return toast('No music files there.', 'warn');
    const docs = await Importer.importPaths(audio, { scope: 'playlist', noSave: true, progressTitle: 'Adding songs' });
    const add = docs.filter(d => d.kind === 'audio').map(d => ({ id: M.uid('t'), file: d.file, name: d.name, dur: 0 }));
    doc.tracks = (doc.tracks || []).concat(add);
    changed(doc); probe(doc);
    toast('Added ' + add.length + ' song' + (add.length === 1 ? '' : 's'));
  };
  const expand = async paths => (await bp.call('paths:expand', paths)) || [];
  const pickFolder = async () => { const f = await bp.call('dialog:folder'); if (!f) return null; const ex = await expand([f]); return { name: songName(f), files: (ex[0] && ex[0].files) || [] }; };
  const pickFiles = () => bp.call('dialog:open', { title: 'Choose songs', filters: [{ name: 'Music', extensions: M.MEDIA_EXT.audio }] });

  // The plugin's "add": choose a folder or some songs
  Music.create = (o = {}) => {
    const make = async (paths, name) => { const d = await Music.fromFiles(paths, name); if (!d) return; S.insertDocs([d], o.where); toast('Made “' + d.name + '” with ' + d.tracks.length + ' song' + (d.tracks.length === 1 ? '' : 's')); };
    menu(o.x || 400, o.y || 200, [
      { label: 'Choose a folder of songs…', icon: 'folder', onClick: async () => { const f = await pickFolder(); if (f) make(f.files, f.name); } },
      { label: 'Choose songs…', icon: 'music', onClick: async () => { const p = await pickFiles(); if (p && p.length) make(p, p.length === 1 ? songName(p[0]) : 'Playlist'); } },
      { label: 'Empty playlist', onClick: () => { const d = Music.newDoc('Playlist', []); S.insertDocs([d], o.where); Music.open(d.id); } }]);
  };

  // Files or folders dropped/pasted into the playlist or slide area. Music can become one playlist tile.
  // Returns the docs to insert (already saved), or [] if cancelled.
  Importer.importForPlaylist = async (paths, opts = {}) => {
    let ex = [];
    try { ex = await expand(paths); } catch (e) { ex = paths.map(p => ({ dir: false, path: p })); }
    const flat = ex.flatMap(x => x.dir ? x.files : [x.path]);
    const audioCount = flat.filter(isAudio).length;
    const dirs = ex.filter(x => x.dir && x.files.some(isAudio));
    if (audioCount >= 2 || dirs.length) {
      const choice = await askMusic(audioCount, dirs.length === 1 && dirs[0].name);
      if (!choice) return [];
      if (choice === 'playlist') {
        const out = [];
        for (const d of dirs) { const pl = await Music.fromFiles(d.files.filter(isAudio), d.name); if (pl) { S.saveDoc(pl); out.push(pl); } }
        const loose = ex.filter(x => !x.dir && isAudio(x.path)).map(x => x.path);
        if (loose.length) { const pl = await Music.fromFiles(loose, loose.length === 1 ? songName(loose[0]) : 'Playlist'); if (pl) { S.saveDoc(pl); out.push(pl); } }
        const rest = flat.filter(p => !isAudio(p));
        if (rest.length) out.push(...await Importer.importCombined(rest, opts));
        if (out.length) toast(out.filter(Music.isPlaylist).map(d => '“' + d.name + '” (' + d.tracks.length + ' songs)').join(', ') + ' added');
        return out;
      }
    }
    return flat.length ? Importer.importCombined(flat, opts) : [];
  };
  const askMusic = (n, folderName) => new Promise(resolve => {
    let picked = null;
    UI.modal(folderName ? 'Add “' + folderName + '”' : 'Add ' + n + ' songs', body => {
      body.append(h('p', null, n + ' song' + (n === 1 ? '' : 's') + ' found. Make one playlist tile you can skip through, or add each song as its own item? Copies are made — the originals aren’t moved or changed.'));
    }, { width: 480, onClose: () => resolve(picked), buttons: [
      { label: 'Cancel', onClick: c => c() },
      { label: 'Each song separately', onClick: c => { picked = 'separate'; c(); } },
      { label: 'One music playlist', primary: true, onClick: c => { picked = 'playlist'; c(); } }] });
  });

  // ---- Playing ----
  // What's queued: the playlist's songs in order (or shuffled), and where we are in it.
  const Q = Music.queue = { docId: null, ids: [], pos: 0 };
  let rev = 0;
  const shuffled = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // Songs cued to play next (from the playlist view), per playlist, in order
  const cues = Music.cues = {};
  const cuesOf = doc => (cues[doc.id] = (cues[doc.id] || []).filter(id => playable(doc).some(t => t.id === id)));
  function buildQueue(doc, firstId) {
    let ids = playable(doc).map(t => t.id);
    Q.shuffled = !!doc.shuffle;
    if (doc.shuffle) { ids = shuffled(ids); if (firstId && ids.includes(firstId)) ids = [firstId, ...ids.filter(x => x !== firstId)]; Q.ids = ids; Q.pos = 0; }
    else { Q.ids = ids; Q.pos = Math.max(0, firstId ? ids.indexOf(firstId) : 0); }
    Q.docId = doc.id;
  }
  const trackDoc = (doc, t) => ({ id: doc.id + ':' + t.id, type: 'media', kind: 'audio', name: t.name, file: t.file, tempo: t.tempo || null, volume: doc.volume !== undefined ? doc.volume : 1, loop: doc.repeat === 'one', loopMode: 'normal', inPoint: 0, outPoint: 0, playlistId: doc.id });
  // The Music layer for the song at the current spot
  function layerFor(doc, mix) {
    const t = (doc.tracks || []).find(x => x.id === Q.ids[Q.pos]);
    if (!t) return null;
    return { crossfade: mix || 0, tempoMatch: !!doc.match, key: 'a-' + doc.id + '-' + t.id + '-' + (++rev), doc: trackDoc(doc, t), playlist: { docId: doc.id, trackId: t.id, pos: Q.pos, count: Q.ids.length } };
  }
  // Called by Live.goLive: start the playlist (from a chosen song, or the top)
  Music.startLayer = (doc, trackId) => {
    if (!playable(doc).length) { toast(enabled(doc).length ? 'None of the songs in “' + doc.name + '” can play — double-click it to check them' : '“' + doc.name + '” has no songs ticked — double-click it to add or pick some', 'warn'); return null; }
    if (!trackId && cuesOf(doc).length) trackId = cues[doc.id].shift(); // a cued song goes first
    failRun = 0;
    buildQueue(doc, trackId);
    setTimeout(() => prepare(doc), 0);
    return layerFor(doc);
  };
  // Auto mix needs to know where each song's sound really ends (and its tempo): the output works it out
  // for the song playing and the next one, and it's saved on the playlist so it's only done once.
  function prepare(doc) {
    if (!(+doc.mix) || Q.docId !== doc.id) return;
    const ids = [Q.ids[Q.pos], Q.ids[Q.pos + 1] || Q.ids[0]];
    const files = ids.map(id => (doc.tracks || []).find(t => t.id === id)).filter(t => t && !t.tempo && t.file).map(t => t.file);
    for (const f of new Set(files)) analyse(f);
  }
  // Worked out here (not on the output screen, so its pictures never stutter), one song at a time
  const queue = [], busy = new Set(); let running = false;
  function analyse(file) {
    if (busy.has(file) || !window.BPTempo) return;
    busy.add(file); queue.push(file);
    if (!running) runQueue();
  }
  async function runQueue() {
    running = true;
    while (queue.length) {
      const file = queue.shift();
      try {
        const raw = await bp.call('media:read', file);
        if (raw) {
          const bytes = raw instanceof ArrayBuffer ? raw : raw.buffer ? raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) : new Uint8Array(raw).buffer;
          const ctx = new OfflineAudioContext(1, 1, 44100);
          const buf = await ctx.decodeAudioData(bytes);
          Music.gotTempo(file, await BPTempo.beatInfo(buf));
        }
      } catch (e) { /* can't read that one: it just blends without the extra smarts */ }
      busy.delete(file);
    }
    running = false;
  }
  Music.analyse = analyse;
  Music.gotTempo = (file, info) => {
    if (!info) return;
    for (const d of Object.values(S.docs)) {
      if (!Music.isPlaylist(d)) continue;
      let hit = false; for (const t of d.tracks || []) if (t.file === file && !t.tempo) { t.tempo = info; hit = true; }
      if (hit) S.saveDoc(d, { quiet: true });
    }
    const a = S.layers.audio; if (a && a.playlist && a.doc.file === file) a.doc.tempo = info;
    paintOpen();
  };
  Music.current = () => { const a = S.layers.audio; if (!a || !a.playlist) return null; const doc = S.docs[a.playlist.docId]; return doc ? { doc, track: (doc.tracks || []).find(t => t.id === a.playlist.trackId), layer: a } : null; };
  Music.playingDoc = () => { const c = Music.current(); return c ? c.doc.id : null; };
  function go(doc, mix) {
    // Pass over songs that were unticked or found unplayable since the queue was made
    const ok = new Set(playable(doc).map(t => t.id));
    while (Q.ids.length && Q.pos < Q.ids.length && !ok.has(Q.ids[Q.pos])) Q.ids.splice(Q.pos, 1);
    if (Q.pos >= Q.ids.length) { if (doc.repeat === 'off' || !ok.size) { S.layers.audio = null; Live.push(); paintOpen(); return; } buildQueue(doc); }
    const a = layerFor(doc, mix); if (!a) { S.layers.audio = null; } else S.layers.audio = a; Live.push(); paintOpen(); prepare(doc); }
  // Auto mix: how long songs overlap (0 = off). Skipping by hand also blends, but quicker.
  const mixFor = (doc, o) => { const m = +doc.mix || 0; if (!m) return 0; const st = (S.status || {}).audio; if (!st || st.paused) return 0; return o.auto ? m : Math.min(m, 2); };
  Music.next = (o = {}) => {
    const c = Music.current(); if (!c) return;
    const doc = c.doc;
    const mix = o.mix !== undefined ? o.mix : mixFor(doc, o);
    if (Q.docId !== doc.id) buildQueue(doc, c.layer.playlist.trackId);
    if (!o.noCue && cuesOf(doc).length) {
      // A cued song plays next: it goes in right after this one (and isn't played twice later on)
      const id = cues[doc.id].shift();
      const later = Q.ids.indexOf(id, Q.pos + 1); if (later > -1) Q.ids.splice(later, 1);
      Q.ids.splice(Q.pos + 1, 0, id); Q.pos++;
      return go(doc, mix);
    }
    if (Q.pos + 1 < Q.ids.length) Q.pos++;
    else if (doc.repeat === 'off' && o.auto) { S.layers.audio = null; Live.push(); paintOpen(); return; }
    else { const last = Q.ids[Q.pos]; buildQueue(doc); if (doc.shuffle && Q.ids.length > 1 && Q.ids[0] === last) Q.ids.push(Q.ids.shift()); }
    go(doc, mix);
  };
  Music.prev = () => {
    const c = Music.current(); if (!c) return;
    const st = (S.status || {}).audio;
    if (st && st.t > 3) return Live.audio('restart');
    if (Q.docId !== c.doc.id) buildQueue(c.doc, c.layer.playlist.trackId);
    Q.pos = Q.pos > 0 ? Q.pos - 1 : Q.ids.length - 1;
    go(c.doc, mixFor(c.doc, {}));
  };
  // Play a particular song now (from the full list)
  Music.playTrack = (doc, trackId) => {
    const t = (doc.tracks || []).find(x => x.id === trackId); if (!t) return;
    if (t.off || t.bad) { t.off = false; t.bad = undefined; changed(doc); } // asked for by name: give it another go
    failRun = 0;
    if (cues[doc.id]) cues[doc.id] = cues[doc.id].filter(x => x !== trackId);
    const en = S.playlist() && S.playlist().entries.find(e => e.docId === doc.id);
    if (Music.playingDoc() === doc.id) { const i = Q.ids.indexOf(trackId); if (i >= 0 && Q.docId === doc.id && !doc.shuffle) { Q.pos = i; return go(doc); } buildQueue(doc, trackId); return go(doc); }
    Live.goLive(en ? en.id : null, doc.id, 0, { trackId });
  };
  // Cue a song to play next (or first, if the playlist isn't playing yet). Cue several and they play in that order.
  Music.cue = (doc, trackId) => {
    const t = (doc.tracks || []).find(x => x.id === trackId); if (!t) return;
    if (t.off || t.bad) { t.off = false; t.bad = undefined; S.saveDoc(doc); }
    const list = cuesOf(doc);
    if (list.includes(trackId)) { cues[doc.id] = list.filter(x => x !== trackId); toast('Uncued “' + t.name + '”'); }
    else { list.push(trackId); toast((Music.playingDoc() === doc.id ? (list.length === 1 ? 'Plays next: “' : 'Cued (' + list.length + ' in line): “') : 'Plays first when the playlist starts: “') + t.name + '”'); }
    paintOpen(); Live.renderTransport && Live.renderTransport();
  };
  Music.clearCues = doc => { cues[doc.id] = []; paintOpen(); };
  Music.upNext = doc => {
    const c = cuesOf(doc); if (c.length) return (doc.tracks || []).find(t => t.id === c[0]);
    if (Q.docId !== doc.id) return null;
    const id = Q.pos + 1 < Q.ids.length ? Q.ids[Q.pos + 1] : (doc.repeat === 'off' ? null : Q.ids[0]);
    return id ? (doc.tracks || []).find(t => t.id === id) : null;
  };
  // A song couldn't play: mark it, say so, and move on to the next one (stops if several fail in a row)
  let failRun = 0;
  Music.trackFailed = st => {
    const c = Music.current(); if (!c || st.docId !== c.layer.doc.id || !c.track) return false;
    const why = { unsupported: 'this kind of file can’t be played (convert it to MP3)', decode: 'the file is damaged or can’t be played (convert it to MP3)', missing: 'the file is missing' }[st.why] || 'it couldn’t be played';
    c.track.bad = st.why || 'error'; S.saveDoc(c.doc, { quiet: true });
    failRun++;
    if (failRun >= Math.min(3, playable(c.doc).length + 1) || !playable(c.doc).length) { toast('Stopped “' + c.doc.name + '”: songs couldn’t be played — ' + why, 'warn'); S.layers.audio = null; Live.push(); paintOpen(); return true; }
    toast('Skipped “' + c.track.name + '”: ' + why, 'warn');
    Music.next({ auto: true, mix: 0, force: true });
    return true;
  };
  // A song finished on the output
  Music.ended = st => { const c = Music.current(); if (c && st.docId === c.layer.doc.id) { failRun = 0; Music.next({ auto: true }); return true; } return false; };

  // Shuffle / repeat / list changes keep the song that's playing, and carry on from there
  function changed(doc) {
    S.saveDoc(doc);
    if (Music.playingDoc() === doc.id) {
      const cur = S.layers.audio.playlist.trackId;
      const ids = playable(doc).map(t => t.id), stillThere = ids.includes(cur);
      if (doc.shuffle && Q.docId === doc.id && Q.shuffled) {
        // Keep the shuffled order: drop songs that went, add new ones at random places still to come
        const keep = Q.ids.filter(id => ids.includes(id) || id === cur), fresh = shuffled(ids.filter(id => !keep.includes(id)));
        for (const id of fresh) { const at = Math.max(keep.indexOf(cur) + 1, 0); keep.splice(at + Math.floor(Math.random() * (keep.length - at + 1)), 0, id); }
        Q.ids = keep.filter(id => id !== cur || stillThere); Q.pos = stillThere ? Q.ids.indexOf(cur) : Math.max(-1, keep.indexOf(cur) - 1);
      } else {
        buildQueue(doc, stillThere ? cur : null);
        if (stillThere && !doc.shuffle) Q.pos = Q.ids.indexOf(cur);
        if (!stillThere) Q.pos = -1; // the song playing was unticked or removed: the next one is the first
      }
      S.layers.audio.playlist.count = Q.ids.length; S.layers.audio.playlist.pos = Math.max(0, Q.pos);
      if (doc.repeat === 'one' !== !!S.layers.audio.doc.loop) { S.layers.audio.doc.loop = doc.repeat === 'one'; bp.call('output:cmd', { action: 'audio', op: 'loop', value: doc.repeat === 'one', mode: 'normal' }); }
      if (Live.forgetCard) Live.forgetCard('audio');
      Live.renderTransport();
    }
    paintOpen();
    S.emit('grid');
  }
  Music.changed = changed;
  Music.toggleShuffle = doc => { doc.shuffle = !doc.shuffle; Q.shuffled = false; changed(doc); toast(doc.shuffle ? 'Shuffle on' : 'Shuffle off'); };
  const REPEATS = { all: 'Repeat the playlist', one: 'Repeat this song', off: 'Stop after the last song' };
  Music.REPEATS = REPEATS;
  Music.setRepeat = (doc, r) => { doc.repeat = r; changed(doc); };
  const MIXES = [0, 3, 6, 10];
  Music.MIXES = MIXES;
  Music.setMix = (doc, secs) => { doc.mix = secs; if (secs) doc.mixLast = secs; changed(doc); if (Music.playingDoc() === doc.id) prepare(doc); toast(secs ? 'Auto mix on: songs blend over ' + secs + ' s' : 'Auto mix off'); };
  Music.toggleMatch = doc => { doc.match = !doc.match; changed(doc); toast(doc.match ? 'Match tempo on: the next song is nudged to the same speed and starts on the beat' : 'Match tempo off'); };
  Music.toggleMix = doc => Music.setMix(doc, doc.mix ? 0 : (doc.mixLast || 6));
  // Start the next song a little before this one ends, so they blend
  let mixedKey = null;
  function autoMix(st) {
    const c = Music.current(); if (!c) return;
    const a = st && st.audio, m = +c.doc.mix || 0;
    if (!m || !a || a.paused || !a.dur || c.doc.repeat === 'one' || mixedKey === c.layer.key) return;
    if (a.dur < m * 2 + 2) return;                                   // too short to blend
    if (c.doc.repeat === 'off' && Q.docId === c.doc.id && Q.pos + 1 >= Q.ids.length) return; // last song: let it finish
    // Blend before the sound actually stops (songs often end with silence), with a little room to spare
    const tp = c.track && c.track.tempo, end = tp && tp.end > m && tp.end <= a.dur + 0.5 ? tp.end : a.dur;
    if (end - a.t <= m + 0.4 && a.t > 1) { mixedKey = c.layer.key; Music.next({ auto: true, mix: m }); }
  }
  Music.cycleRepeat = doc => Music.setRepeat(doc, doc.repeat === 'all' ? 'one' : doc.repeat === 'one' ? 'off' : 'all');

  // Controls under the music on the right (prev / next / shuffle / repeat / open the list)
  Music.controls = () => {
    const c = Music.current(); if (!c) return null;
    const { doc, layer } = c;
    const rep = doc.repeat || 'all';
    return h('div.tp-row.mp-row', null,
      h('button.icon-btn', { title: 'Previous song (or back to the start of this one)', onclick: () => Music.prev() }, UI.icon('skipBack', 14)),
      h('button.icon-btn', { title: (n => n ? 'Next: ' + n.name + (cuesOf(doc).length ? ' (cued)' : '') : 'Next song')(Music.upNext(doc)), onclick: () => Music.next() }, UI.icon('skipNext', 14)),
      h('button.icon-btn' + (doc.shuffle ? '.on' : ''), { title: doc.shuffle ? 'Shuffle is on' : 'Shuffle is off', onclick: () => Music.toggleShuffle(doc) }, UI.icon('shuffle', 14)),
      h('button.icon-btn.mp-rep' + (rep !== 'off' ? '.on' : ''), { title: REPEATS[rep] + ' (click to change)', onclick: () => Music.cycleRepeat(doc) }, UI.icon('loop', 14), rep === 'one' ? h('span.tp-looptag', null, '1') : null),
      h('button.btn.small.mp-mix' + (doc.mix ? '.on' : ''), { title: doc.mix ? 'Auto mix: songs blend over ' + doc.mix + ' s (click to turn off, right-click to change)' : 'Auto mix is off — click to blend songs into each other', onclick: () => Music.toggleMix(doc), oncontextmenu: e => { e.preventDefault(); menu(e.clientX, e.clientY, [...MIXES.map(s => ({ label: s ? 'Blend over ' + s + ' s' : 'Off', checked: (+doc.mix || 0) === s, onClick: () => Music.setMix(doc, s) })), { sep: true }, { label: 'Match tempo', hint: 'beat-matched blend', checked: !!doc.match, onClick: () => Music.toggleMatch(doc) }]); } }, doc.mix ? 'Mix ' + doc.mix + 's' : 'Mix'),
      h('span.flex'),
      h('span.mp-pos', { title: 'Song ' + (layer.playlist.pos + 1) + ' of ' + layer.playlist.count + ' in “' + doc.name + '”' }, (layer.playlist.pos + 1) + ' / ' + layer.playlist.count),
      h('button.icon-btn', { title: 'See the whole playlist', onclick: () => Music.open(doc.id) }, UI.icon('layers', 14)));
  };

  // The "now playing" line on the playlist tile
  Music.paintNow = () => {
    const c = Music.current();
    document.querySelectorAll('[data-mp-now]').forEach(el => {
      const on = c && c.doc.id === el.dataset.mpNow;
      const txt = on && c.track ? '▶ ' + c.track.name : '';
      if (el.textContent !== txt) el.textContent = txt;
      el.hidden = !on;
    });
  };

  // ---- The full playlist view ----
  let openView = null;
  function paintOpen() { if (openView) openView.paint(); }
  Music.open = docId => {
    const doc = S.docs[docId]; if (!Music.isPlaylist(doc)) return;
    if (openView) openView.close();
    let dragId = null, selId = null;
    const m = UI.modal('', body => {
      body.classList.add('mp-body');
      const name = h('input.input.mp-name', { value: doc.name, title: 'Playlist name' });
      name.addEventListener('change', () => { doc.name = name.value.trim() || doc.name; changed(doc); S.emit('playlist'); });
      const summary = h('span.muted.mp-sum');
      const head = h('div.mp-head', null, h('span.mp-ic', null, UI.icon('music', 22)), name, summary);
      const bar = h('div.mp-bar');
      const list = h('div.mp-list', { tabindex: 0 });
      const now = h('div.mp-now-bar');
      body.append(head, bar, list, now);

      const btn = (icon, label, title, fn, on) => h('button.btn.small' + (on ? '.on' : ''), { title, onclick: fn }, icon ? UI.icon(icon, 13) : null, label ? (icon ? ' ' : '') + label : null);
      function paintBar() {
        bar.innerHTML = '';
        const playing = Music.playingDoc() === doc.id;
        const paused = playing && (S.status && S.status.audio && S.status.audio.paused);
        const row1 = h('div.mp-bar-row'), row2 = h('div.mp-bar-row');
        row1.append(
          btn(playing && !paused ? 'pause' : 'play', playing ? (paused ? 'Play' : 'Pause') : 'Play', playing ? 'Play / pause' : 'Start the playlist', () => { if (playing) Live.audio('toggle'); else Music.playTrack(doc, (selId && enabled(doc).some(t => t.id === selId)) ? selId : (enabled(doc)[0] || {}).id); }),
          btn('skipBack', '', 'Previous song', () => Music.prev()),
          btn('skipNext', '', 'Next song', () => Music.next()),
          h('span.mp-gap'),
          btn('shuffle', 'Shuffle', doc.shuffle ? 'Shuffle is on' : 'Shuffle is off', () => Music.toggleShuffle(doc), doc.shuffle),
          repeatSelect(),
          h('span.flex'),
          mixSelect(),
          btn(null, 'Match tempo', doc.match ? 'On: when songs blend, the next one is nudged to the same speed and starts on the beat' : 'Off: blends without matching speed', () => Music.toggleMatch(doc), doc.match));
        row2.append(
          btn(null, 'Sort ▾', 'Put the songs in a different order', e => menu(e.clientX, e.clientY, sortItems())),
          btn(null, 'Tick all', 'Play every song', () => { doc.tracks.forEach(t => { t.off = false; }); changed(doc); }),
          btn(null, 'Untick all', 'Untick every song (then tick the ones you want)', () => { doc.tracks.forEach(t => { t.off = true; }); changed(doc); }),
          h('span.flex'),
          btn('plus', 'Add ▾', 'Add songs or a whole folder (or drop them on the list)', e => menu(e.clientX, e.clientY, [
            { label: 'Songs…', icon: 'music', onClick: async () => { const p = await pickFiles(); if (p && p.length) Music.addFiles(doc, p); } },
            { label: 'A folder of songs…', icon: 'folder', onClick: async () => { const f = await pickFolder(); if (f) Music.addFiles(doc, f.files); } }])));
        bar.append(row1, row2);
      }
      function mixSelect() {
        const s = h('select.input.mp-rep-sel', { title: 'Auto mix: blend each song into the next' }, ...MIXES.map(k => h('option', { value: k, selected: (+doc.mix || 0) === k }, k ? 'Auto mix ' + k + ' s' : 'No auto mix')));
        s.addEventListener('change', () => Music.setMix(doc, +s.value));
        return s;
      }
      function repeatSelect() {
        const s = h('select.input.mp-rep-sel', { title: 'When a song ends' }, ...Object.entries(REPEATS).map(([k, l]) => h('option', { value: k, selected: (doc.repeat || 'all') === k }, l)));
        s.addEventListener('change', () => Music.setRepeat(doc, s.value));
        return s;
      }
      const sortItems = () => {
        const by = (f, dir = 1) => () => { doc.tracks.sort((a, b) => f(a, b) * dir); changed(doc); };
        const nm = (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true });
        return [
          { label: 'Name A → Z', onClick: by(nm) }, { label: 'Name Z → A', onClick: by(nm, -1) },
          { label: 'Shortest first', onClick: by((a, b) => (a.dur || 0) - (b.dur || 0)) }, { label: 'Longest first', onClick: by((a, b) => (b.dur || 0) - (a.dur || 0)) },
          { label: 'Reverse the order', onClick: () => { doc.tracks.reverse(); changed(doc); } },
          { sep: true },
          { label: 'Mix up the order (once)', hint: 'keeps it', onClick: () => { doc.tracks = shuffled(doc.tracks); changed(doc); } }];
      };
      function paintList() {
        const keep = list.scrollTop;
        list.innerHTML = '';
        const cur = Music.current(), curId = cur && cur.doc.id === doc.id ? cur.layer.playlist.trackId : null;
        if (!doc.tracks.length) list.appendChild(h('div.empty.mp-empty', null, UI.icon('music', 26), h('div', null, 'No songs yet'), h('div.muted', null, 'Drop songs or a folder here, or use Add')));
        const cueList = cuesOf(doc);
        doc.tracks.forEach((t, i) => {
          const cueAt = cueList.indexOf(t.id);
          const tick = h('input', { type: 'checkbox', checked: !t.off, title: t.off ? 'Not playing — tick to include' : 'Included — untick to skip' });
          tick.addEventListener('change', () => { t.off = !tick.checked; changed(doc); });
          const nm = h('span.mp-tname', { title: 'Double-click to rename' }, t.name);
          nm.addEventListener('dblclick', e => {
            e.stopPropagation();
            const inp = h('input.input.mp-rename', { value: t.name });
            nm.replaceWith(inp); inp.focus(); inp.select();
            const done = save => { if (save && inp.value.trim()) { t.name = inp.value.trim(); changed(doc); } else paintList(); };
            inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
            inp.addEventListener('blur', () => done(true));
          });
          const BAD = { unsupported: 'Can’t play this kind of file — convert it to MP3', decode: 'Damaged or unplayable file — convert it to MP3', missing: 'The file is missing' };
          const row = h('div.mp-track' + (t.off ? '.off' : '') + (t.bad ? '.bad' : '') + (t.id === curId ? '.playing' : '') + (t.id === selId ? '.sel' : '') + (cueAt > -1 ? '.cued' : ''), { draggable: true, dataset: { id: t.id }, title: 'Drag to reorder · double-click to play now · right-click for more' },
            h('span.mp-grip', null, '⋮⋮'), tick, h('span.mp-num', null, t.id === curId ? '▶' : String(i + 1)),
            h('span.mp-tcell', null, nm,
              cueAt > -1 ? h('span.mp-cuetag', { title: 'Cued — plays ' + (cueAt ? 'after ' + cueAt + ' other cued song' + (cueAt > 1 ? 's' : '') : 'next') }, cueAt ? 'Cued ' + (cueAt + 1) : 'Next') : null,
              t.bad ? h('span.mp-badtag', { title: (BAD[t.bad] || 'Couldn’t be played') + ' · double-click to try again' }, '⚠ can’t play') : null),
            h('span.mp-dur', { title: t.tempo && t.tempo.bpm ? 'About ' + Math.round(t.tempo.bpm) + ' beats per minute' : '' }, (t.tempo && t.tempo.bpm ? Math.round(t.tempo.bpm) + ' bpm  ' : '') + (t.dur ? fmt(t.dur) : '')),
            h('button.icon-btn.small' + (cueAt > -1 ? '.on' : ''), { title: cueAt > -1 ? 'Uncue' : (Music.playingDoc() === doc.id ? 'Cue: play this next' : 'Cue: play this first'), onclick: e => { e.stopPropagation(); Music.cue(doc, t.id); } }, UI.icon('skipNext', 12)),
            h('button.icon-btn.small', { title: 'Play this song now', onclick: e => { e.stopPropagation(); Music.playTrack(doc, t.id); } }, UI.icon('play', 12)),
            h('button.icon-btn.small', { title: 'Remove from the playlist', onclick: e => { e.stopPropagation(); doc.tracks = doc.tracks.filter(x => x.id !== t.id); changed(doc); } }, UI.icon('x', 12)));
          row.addEventListener('contextmenu', e => {
            e.preventDefault(); selId = t.id;
            menu(e.clientX, e.clientY, [
              { label: 'Play now', icon: 'play', onClick: () => Music.playTrack(doc, t.id) },
              { label: cueAt > -1 ? 'Uncue' : 'Cue (play next)', icon: 'skipNext', onClick: () => Music.cue(doc, t.id) },
              cueList.length ? { label: 'Clear all cues', onClick: () => Music.clearCues(doc) } : null,
              { sep: true },
              { label: t.off ? 'Tick (include)' : 'Untick (skip)', onClick: () => { t.off = !t.off; changed(doc); } },
              { label: 'Move to top', onClick: () => { doc.tracks.splice(doc.tracks.indexOf(t), 1); doc.tracks.unshift(t); changed(doc); } },
              { label: 'Move to bottom', onClick: () => { doc.tracks.splice(doc.tracks.indexOf(t), 1); doc.tracks.push(t); changed(doc); } },
              { label: 'Rename', onClick: () => nm.dispatchEvent(new MouseEvent('dblclick')) },
              { sep: true },
              { label: 'Remove from the playlist', danger: true, onClick: () => { doc.tracks = doc.tracks.filter(x => x.id !== t.id); changed(doc); } }].filter(Boolean));
          });
          row.addEventListener('click', () => { selId = t.id; list.querySelectorAll('.mp-track.sel').forEach(r => r.classList.remove('sel')); row.classList.add('sel'); });
          row.addEventListener('dblclick', () => Music.playTrack(doc, t.id));
          row.addEventListener('dragstart', e => { dragId = t.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-bp-track', t.id); row.classList.add('dragging'); });
          row.addEventListener('dragend', () => { dragId = null; row.classList.remove('dragging'); clearMarks(); });
          list.appendChild(row);
        });
        list.scrollTop = keep;
      }
      const clearMarks = () => list.querySelectorAll('.drop-before,.drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after'));
      const spotAt = y => { const rows = [...list.querySelectorAll('.mp-track')]; for (const r of rows) { const b = r.getBoundingClientRect(); if (y < b.top + b.height / 2) return { row: r, after: false }; } return rows.length ? { row: rows[rows.length - 1], after: true } : null; };
      list.addEventListener('dragover', e => {
        const files = Importer.isFileDrag(e.dataTransfer.types);
        if (!dragId && !files) return;
        e.preventDefault(); e.stopPropagation();
        clearMarks();
        if (dragId) { const s = spotAt(e.clientY); if (s) s.row.classList.add(s.after ? 'drop-after' : 'drop-before'); }
        else list.classList.add('drop-files');
      });
      list.addEventListener('dragleave', e => { if (!list.contains(e.relatedTarget)) { clearMarks(); list.classList.remove('drop-files'); } });
      list.addEventListener('drop', async e => {
        e.preventDefault(); e.stopPropagation(); list.classList.remove('drop-files');
        if (dragId) {
          const s = spotAt(e.clientY); clearMarks();
          const from = doc.tracks.findIndex(t => t.id === dragId); if (from < 0 || !s) return;
          const [t] = doc.tracks.splice(from, 1);
          let to = doc.tracks.findIndex(x => x.id === s.row.dataset.id); if (to < 0) to = doc.tracks.length; else if (s.after) to++;
          doc.tracks.splice(to, 0, t); changed(doc);
          return;
        }
        const paths = (await Importer.dropPaths(e)); if (!paths.length) return;
        const ex = await expand(paths);
        Music.addFiles(doc, ex.flatMap(x => x.dir ? x.files : [x.path]));
      });
      list.addEventListener('keydown', e => {
        if (!selId) return;
        const i = doc.tracks.findIndex(t => t.id === selId); if (i < 0) return;
        if (e.key === 'Delete') { e.preventDefault(); doc.tracks.splice(i, 1); selId = (doc.tracks[i] || doc.tracks[i - 1] || {}).id || null; changed(doc); }
        else if (e.key === 'Enter') { e.preventDefault(); Music.playTrack(doc, selId); }
        else if (e.key === 'c' || e.key === 'C') { e.preventDefault(); Music.cue(doc, selId); }
        else if (e.key === ' ') { e.preventDefault(); const t = doc.tracks[i]; t.off = !t.off; changed(doc); }
        else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey) { e.preventDefault(); const j = i + (e.key === 'ArrowUp' ? -1 : 1); if (j < 0 || j >= doc.tracks.length) return; const [t] = doc.tracks.splice(i, 1); doc.tracks.splice(j, 0, t); changed(doc); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const j = Math.max(0, Math.min(doc.tracks.length - 1, i + (e.key === 'ArrowUp' ? -1 : 1))); selId = doc.tracks[j].id; paintList(); const r = list.querySelector('.mp-track.sel'); if (r) r.scrollIntoView({ block: 'nearest' }); }
      });
      function paintSummary() {
        const on = enabled(doc), total = on.reduce((a, t) => a + (t.dur || 0), 0);
        summary.textContent = on.length + ' of ' + doc.tracks.length + ' song' + (doc.tracks.length === 1 ? '' : 's') + ' ticked' + (total ? ' · ' + fmt(total) : '') + ((n => n ? ' · ' + n + ' can’t play' : '')(doc.tracks.filter(t => t.bad).length));
      }
      function paintNowBar() {
        const c = Music.current(), st = (S.status || {}).audio;
        const on = c && c.doc.id === doc.id;
        const nx = Music.upNext(doc), cq = cuesOf(doc);
        const nextTxt = nx ? '   ·   Next: ' + nx.name + (cq.length ? ' (cued)' : '') : '';
        const txt = on && c.track ? (st && st.paused ? 'Paused: ' : 'Now playing: ') + c.track.name + (st && st.dur ? '  ' + fmt(st.t) + ' / ' + fmt(st.dur) : '') + nextTxt : (Music.playingDoc() ? 'Another playlist is playing' : 'Not playing') + (cq.length ? '   ·   Starts with: ' + ((doc.tracks || []).find(t => t.id === cq[0]) || {}).name : '');
        if (now.textContent !== txt) now.textContent = txt;
        now.classList.toggle('on', !!on);
      }
      openView = { close: () => m.close(), paint: () => { if (name !== document.activeElement && name.value !== doc.name) name.value = doc.name; paintBar(); paintList(); paintSummary(); paintNowBar(); }, tick: () => { paintNowBar(); const playing = Music.playingDoc() === doc.id, paused = !!(S.status && S.status.audio && S.status.audio.paused); const key = playing + ':' + paused; if (openView.lastKey !== key) { openView.lastKey = key; paintBar(); } }, docId: doc.id };
      openView.paint();
      setTimeout(() => list.focus(), 40);
    }, { wide: true, noFocus: true, onClose: () => { openView = null; } });
    m.el.classList.add('mp-modal');
  };
  // Live calls this with each status update (cheap: only the now-playing line)
  Music.onStatus = st => { autoMix(st); if (openView) openView.tick(); };
})();
