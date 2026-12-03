// Right-click menus for empty space: the Library, the playlist and the slide area.
// The same actions are also on the ＋ Add / ⋯ buttons, keyboard shortcuts and drag and drop,
// so there's always more than one way to do something.
(function () {
  const { h, menu, ask, toast } = UI;
  const M = BPModel;
  const C = window.ContextMenus = {};
  const clipText = () => Select.clip ? ' (' + Select.clipLabel() + ')' : '';

  // ---------- Library ----------
  C.newFolder = async () => {
    // Made straight away as "NEW FOLDER", then named right there in the list (no pop-up)
    let n = 1, name; do { name = 'NEW FOLDER' + (n > 1 ? ' ' + n : ''); n++; } while (S.library.folders.some(x => x.name === name));
    const f = { id: M.uid('f'), name };
    S.library.folders.push(f); S.saveLibrary(); Library.open[f.id] = true; Library.render();
    requestAnimationFrame(() => Library.renameFolder(f));
    return f;
  };
  C.importToLibrary = async folderId => {
    const p = await bp.call('dialog:open'); if (!p.length) return;
    await Importer.importPaths(p, { scope: 'library', folderId: folderId || null });
    if (folderId) Library.open[folderId] = true;
    S.emit('library'); Library.render();
  };
  C.newLibraryItem = (folderId, song) => {
    const d = M.newPresentation(song ? 'New song' : 'New presentation', { scope: 'library', themeId: song ? (S.library.songThemeId || S.library.defaultThemeId) : S.library.defaultThemeId, isSong: !!song });
    if (folderId) d.folderId = folderId; else if (S.campus) d.workspaces = [S.campus];
    d.slides.push(M.newSlide(song ? S.defaultTheme('songThemeId') : S.defaultTheme(), ''));
    S.saveDoc(d); if (folderId) Library.open[folderId] = true; S.emit('library'); Editor.open(d.id);
  };
  C.libraryItems = folderId => [
    folderId ? null : { label: 'New folder', icon: 'folder', onClick: C.newFolder },
    folderId ? null : { label: 'New heading', icon: 'type', onClick: () => Library.addMark('heading') },
    folderId ? null : { label: 'New divider', icon: 'minus', onClick: () => Library.addMark('divider') },
    { label: 'Import files' + (folderId ? ' into this folder' : '') + '…', icon: 'download', onClick: () => C.importToLibrary(folderId) },
    { label: 'New presentation', onClick: () => C.newLibraryItem(folderId, false) },
    { label: 'New song', onClick: () => C.newLibraryItem(folderId, true) },
    { label: 'Paste' + (folderId ? ' into this folder' : '') + clipText(), hint: folderId ? '' : 'Ctrl V', disabled: !Select.clip, onClick: () => Select.pasteToLibrary(folderId || null) }
  ].filter(Boolean);
  C.openLibraryFolder = async () => {
    if (S.settings.libraryFolder === false) return toast('The Library folder is turned off (Settings → Backups & data)', 'warn');
    const r = await bp.call('libfolder:open'); if (r) toast(r, 'error');
  };
  C.libraryArea = (x, y) => menu(x, y, [
    ...C.libraryItems(null),
    { sep: true },
    { label: 'Open Library folder in File Explorer', icon: 'folder', onClick: C.openLibraryFolder },
    { label: 'Check the Library folder now', icon: 'sync', onClick: () => { bp.call('libfolder:rescan'); toast('Checking the Library folder…'); } },
    { label: 'Expand all folders', onClick: () => { S.library.folders.forEach(f => Library.open[f.id] = true); Library.render(); } },
    { label: 'Collapse all folders', onClick: () => { Library.open = {}; Library.render(); } }
  ]);

  // ---------- Playlist (the list of presentations) ----------
  const ensurePl = () => S.playlist() || Playlist.create(S.defaultPlaylistName(), []);
  C.addToEnd = async (type, rename) => {
    const pl = ensurePl();
    let e;
    if (type === 'header') { const v = await ask('Section heading', '', { placeholder: 'e.g. Welcome, Worship, Notices', ok: 'Add' }); if (!v || !v.trim()) return; e = S.newEntry('header', { name: v.trim() }); }
    else e = S.newEntry('separator');
    const sel = S.selEntryId && pl.entries.findIndex(x => x.id === S.selEntryId);
    const at = rename === 'here' && sel >= 0 ? sel + 1 : pl.entries.length;
    pl.entries.splice(at, 0, e); S.savePlaylist(pl); S.emit('playlist'); S.emit('grid');
  };
  C.importToPlaylist = async () => {
    const p = await bp.call('dialog:open'); if (!p.length) return;
    const docs = await Importer.importCombined(p, { scope: 'playlist' });
    if (docs.length) S.insertDocs(docs);
  };
  C.playlistArea = (x, y) => {
    const pl = S.playlist(), has = !!(pl && pl.entries.length);
    menu(x, y, [
      { label: 'Paste' + clipText(), hint: 'Ctrl V', disabled: !Select.clip, onClick: () => Select.pasteEntries(false) },
      { label: 'Paste linked (edits change both)', disabled: !Select.clip || Select.clip.kind !== 'entries', onClick: () => Select.pasteEntries(true) },
      { sep: true },
      { label: 'Import files…', icon: 'download', onClick: C.importToPlaylist },
      { label: 'New', icon: 'plus', sub: Insert.items() },
      { label: 'Add section heading…', onClick: () => C.addToEnd('header') },
      { label: 'Add divider line', onClick: () => C.addToEnd('separator') },
      { label: 'Import run sheet…', onClick: () => RunSheet.open() },
      { sep: true },
      { label: 'Select all', hint: 'Ctrl A', disabled: !has, onClick: () => Select.selectAllEntries() },
      { label: 'Playlist options…', onClick: () => Playlist.menu(x, y) }
    ]);
  };

  // ---------- Slide area ----------
  const isVisual = d => d && d.type === 'media' && (d.kind === 'image' || d.kind === 'video');
  C.addFilesAsSlides = async doc => {
    const p = await bp.call('dialog:open', { filters: [{ name: 'Photos and videos', extensions: [...M.MEDIA_EXT.image, ...M.MEDIA_EXT.video] }] }); if (!p.length) return;
    const docs = await Importer.importPaths(p, { scope: 'playlist', noSave: true });
    const slides = docs.filter(isVisual).map(Importer.slideFromMedia);
    if (!slides.length) return toast('Choose photos or videos to add as slides', 'warn');
    doc.slides.push(...slides); S.saveDoc(doc); S.emit('grid'); S.emit('playlist');
    toast('Added ' + slides.length + ' slide' + (slides.length === 1 ? '' : 's') + ' to “' + doc.name + '”');
  };
  C.docItems = doc => {
    if (!doc || !Importer.canTakeSlides(doc)) return [];
    return [
      { label: 'Add a blank slide to “' + doc.name + '”', onClick: () => Editor.open(doc.id, { addSlide: true }) },
      { label: 'Add photos or videos as slides…', onClick: () => C.addFilesAsSlides(doc) },
      { label: 'Paste slides' + (Select.clip && Select.clip.kind === 'slides' ? clipText() : ''), disabled: !(Select.clip && Select.clip.kind === 'slides'), onClick: () => { Select.slides = null; S.selEntryId = (S.playlist().entries.find(e => e.docId === doc.id) || {}).id || S.selEntryId; Select.pasteSlides(); } },
      { label: 'Edit “' + doc.name + '”', onClick: () => Editor.open(doc.id) },
      { sep: true }
    ];
  };
  C.gridArea = (x, y, doc) => menu(x, y, [
    ...C.docItems(doc),
    { label: 'Import files into the playlist…', icon: 'download', onClick: C.importToPlaylist },
    { label: 'New', icon: 'plus', sub: Insert.items() },
    { label: 'Paste' + (Select.clip && Select.clip.kind === 'entries' ? clipText() : ''), disabled: !Select.clip || (Select.clip.kind === 'slides' && !doc), onClick: () => Select.clip.kind === 'slides' ? Select.pasteSlides() : Select.pasteEntries(false) },
    { label: 'Add section heading…', onClick: () => C.addToEnd('header') }
  ]);

  document.addEventListener('DOMContentLoaded', () => {
    const lib = document.getElementById('library');
    lib.addEventListener('contextmenu', e => { if (e.target.closest('.row')) return; e.preventDefault(); Select.panel = 'library'; C.libraryArea(e.clientX, e.clientY); });
    lib.addEventListener('mousedown', () => { Select.panel = 'library'; });
    const pl = document.getElementById('playlist');
    pl.addEventListener('contextmenu', e => { if (e.target.closest('.row')) return; e.preventDefault(); Select.panel = 'playlist'; C.playlistArea(e.clientX, e.clientY); });
    const grid = document.getElementById('grid');
    grid.addEventListener('contextmenu', e => {
      if (e.target.closest('.thumb:not(.add)')) return;
      e.preventDefault(); Select.panel = 'grid';
      if (Grid.previewFolderId) { const f = S.library.folders.find(x => x.id === Grid.previewFolderId); if (f) return menu(e.clientX, e.clientY, C.libraryItems(f.id)); }
      const block = e.target.closest('.doc-block'), en = block && block.dataset.entry && S.entry(block.dataset.entry);
      let doc = en && S.docs[en.docId];
      if (!doc) { const sel = S.selEntryId && S.entry(S.selEntryId); doc = sel && S.docs[sel.docId]; }
      C.gridArea(e.clientX, e.clientY, doc);
    });
  });
})();
