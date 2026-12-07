// Keeps the phone / iPad remote in step with the operator, and runs its commands.
(function () {
  const RB = window.RemoteBridge = {};

  RB.push = UI.debounce(() => {
    const pl = S.playlist();
    const docs = {};
    if (pl) for (const e of pl.entries) if (e.type === 'doc' && S.docs[e.docId]) docs[e.docId] = S.docs[e.docId];
    const lib = Object.values(S.docs).filter(d => d.scope === 'library').map(d => ({ id: d.id, name: d.name, type: d.type, kind: d.kind, isSong: !!d.isSong, folderId: d.folderId }));
    const L = S.layers;
    bp.call('remote:snapshot', {
      at: Date.now(),
      campus: S.campusObj(), campuses: S.library.campuses,
      playlists: S.campusPlaylists().map(p => ({ id: p.id, name: p.name })),
      playlist: pl, docs, selEntryId: S.selEntryId,
      library: { folders: S.realFolders(), items: lib },
      liveRef: S.live,
      layers: { slide: !!L.slide, media: L.media ? { name: L.media.doc.name, kind: L.media.doc.kind } : null, audio: L.audio ? { name: L.audio.doc.name } : null, logo: L.logo, black: L.black, test: L.test },
      wheel: (() => { const d = S.live && S.docs[S.live.docId]; const s = d && d.slides && S.slidesOf(d)[S.live.index]; const w = s && s.elements.find(e => e.kind === 'wheel'); return w ? { left: BPRender.wheelEntries(w).length - (w.pending ? 1 : 0), last: Live.lastWinner || null } : null; })(),
      hasTimer: (() => { const d = S.live && S.docs[S.live.docId]; const s = d && d.slides && S.slidesOf(d)[S.live.index]; return !!(s && s.elements.some(e => e.kind === 'timer')); })(),
      ccliLicence: S.library.ccliLicence,
      plugins: (window.Plugins && Plugins.CATALOG ? Plugins.CATALOG.filter(p => p.game && Plugins.isEnabled(p.id)) : []).map(p => ({ id: p.id, name: p.name, cat: p.cat, icon: p.icon }))
    }).catch(() => {});
  }, 120);

  // Phone commands run one at a time and never open anything on the PC (see UI.quietly).
  let queue = Promise.resolve(), switching = false;
  const ALLOWED = new Set(['next', 'prev', 'goto', 'clear', 'logo', 'black', 'test', 'media', 'audio', 'spin', 'wheelReset', 'restartTimer', 'select', 'playlist', 'add', 'addLive', 'bible', 'text', 'editText', 'game', 'plugin', 'campus']);
  RB.handle = cmd => {
    if (!cmd || !ALLOWED.has(cmd.action)) return;
    if (cmd.action === 'campus' && switching) return; // already switching: ignore repeat taps
    if (cmd.action === 'campus') switching = true;
    queue = queue.then(() => UI.quietly(() => run(cmd))).catch(e => console.warn('remote', e)).finally(() => { if (cmd.action === 'campus') switching = false; });
    return queue;
  };
  async function run(cmd) {
    if (UI.closeMenu) UI.closeMenu();
    if ($app().hidden && cmd.campus) await Home.enter(cmd.campus, { remote: true });
    switch (cmd.action) {
      case 'next': Live.next(); break;
      case 'prev': Live.prev(); break;
      case 'goto': Live.goLive(cmd.entryId || null, cmd.docId, cmd.index || 0); break;
      case 'clear': Live.act({ all: 'clearAll', slide: 'clearSlide', media: 'clearMedia', audio: 'clearAudio' }[cmd.layer] || 'clearAll'); break;
      case 'logo': Live.act('logo'); break;
      case 'black': Live.act('black'); break;
      case 'test': Live.test(cmd.kind || null); break;
      case 'media': Live.media(cmd.op, tpArgs(cmd)); break;
      case 'audio': Live.audio(cmd.op, tpArgs(cmd)); break;
      case 'spin': Live.spin(); break;
      case 'wheelReset': Live.resetWheel(); break;
      case 'restartTimer': Live.restartTimer(); break;
      case 'select': S.selEntryId = cmd.entryId; S.emit('playlist'); S.emit('grid'); break;
      case 'playlist': S.playlistId = cmd.id; S.selEntryId = null; S.emit('playlist'); S.emit('grid'); break;
      case 'add': if (S.docs[cmd.docId]) S.insertDocs([S.docs[cmd.docId]]); break;
      case 'addLive': if (S.docs[cmd.docId]) { const [e] = S.insertDocs([S.docs[cmd.docId]]); Live.goLive(e.id, cmd.docId, 0); } break;
      case 'bible': try { const p = await bp.call('bible:passage', cmd.ref, cmd.translation); const d = Search.bibleDoc(p); const [e] = S.insertDocs([d]); if (cmd.live) Live.goLive(e.id, d.id, 0); } catch (e) { UI.toast(e.message, 'error'); } break;
      case 'text': { const d = BPModel.newPresentation(String(cmd.text).slice(0, 40)); d.slides.push(BPModel.newSlide(S.defaultTheme(), cmd.text)); const [e] = S.insertDocs([d]); Live.goLive(e.id, d.id, 0); break; }
      case 'game': await Live.gameOp(cmd.elId, cmd.op, cmd.args || {}); break;
      case 'plugin': {
        const pl = S.playlist(); if (!pl) break;
        const before = new Set(pl.entries.map(e => e.id));
        Plugins.addById(cmd.id, { remote: true });
        const e = S.playlist().entries.find(x => !before.has(x.id) && x.docId);
        if (e && cmd.live) Live.goLive(e.id, e.docId, 0);
        break;
      }
      case 'campus': if (cmd.id && (!S.campusObj() || S.campusObj().id !== cmd.id || $app().hidden) && S.library.campuses.some(c => c.id === cmd.id)) await Home.enter(cmd.id, { remote: true }); break;
      case 'editText': {
        const d = S.docs[cmd.docId]; const s = d && d.slides.find(x => x.id === cmd.slideId);
        const t = s && s.elements.find(e => e.kind === 'text');
        if (t) { t.text = cmd.text; delete t.rich; S.saveDoc(d); S.emit('grid'); if (S.live && S.live.docId === d.id) Live.goLive(S.live.entryId, d.id, S.live.index); }
        break;
      }
    }
    RB.push();
  }
  // Numbers a phone may send with play/pause commands: jump to a time, skip, fade length
  function tpArgs(c) { const o = {}; for (const k of ['t', 'by', 'seconds']) if (typeof c[k] === 'number' && isFinite(c[k])) o[k] = Math.max(-3600, Math.min(86400, c[k])); return o; }
  const $app = () => document.getElementById('app');
  S.on('playlist', RB.push); S.on('grid', RB.push); S.on('campus', RB.push);
})();
