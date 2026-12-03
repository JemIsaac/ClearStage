// The Library as real folders on disk, kept in step both ways.
//
//   <data>/Library/<Folder>/<items>      (items not in a folder sit straight in <data>/Library)
//
// Make a folder or drop files in File Explorer and they appear in ClearStage within a few seconds,
// and the other way round. Folders inside folders nest the same way on disk.
// Locked folders (and the Backgrounds folder) are put back if they're deleted or renamed in File Explorer;
// files in a locked folder are put back too. Adding files to a locked folder still works.
//
// Pictures, videos and music show as normal files with their real names. They are copies of
// ClearStage's own stored files (never links), so editing one only changes that Library item.
// Presentations and songs show as small ".bpres" files (copy one to another PC's Library to share it).
// PowerPoints, PDFs and Word files you drop in through File Explorer stay as they are and are imported.
//
// Add, rename, move or delete folders and files in File Explorer and ClearStage follows (deleted
// items go to the Recycle bin). Do the same in ClearStage and the folders follow.
// Safety: if lots of files disappear at once (e.g. the whole folder was deleted), nothing is deleted
// in ClearStage - the files are put back instead.
// Older versions used <Library>/<Workspace>/<Folder>; that layout is moved aside once (into the bin).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const M = require('../shared/model');

const MAX_DEPTH = 8;   // folders inside folders are looked into this deep
const IGNORE = /^(\.|~\$)|^(desktop\.ini|thumbs\.db)$|\.(tmp|part|crdownload)$/i;
const safe = (s, fb) => { const n = String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 80); return n && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? n : fb; };
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const MEDIA_KINDS = ['image', 'video', 'audio'];

class LibraryMirror {
  constructor({ store, importer, log, onPatch, onPdfs, onChanged, onWarn, onProgress, trash }) {
    this.store = store; this.importer = importer; this.log = log || (() => {});
    this.onPatch = onPatch; this.onPdfs = onPdfs; this.onChanged = onChanged; this.onWarn = onWarn; this.onProgress = onProgress || (() => {}); this.trash = trash;
    this.settleMs = 2500; this.running = false; this.again = false; this.ownWriteAt = 0; this.watcher = null;
  }
  root() { return this.store.p('Library'); }
  mfFile() { return this.store.p('library-mirror.json'); }
  enabled() { return this.store.settings.libraryFolder !== false; }

  start() {
    this.stop();
    if (!this.enabled()) return;
    fs.mkdirSync(this.root(), { recursive: true });
    try {
      this.watcher = fs.watch(this.root(), { recursive: true }, (ev, name) => {
        if (!name || IGNORE.test(path.basename(name))) return;
        if (Date.now() - this.ownWriteAt < 2000) return;
        this.kick(1500);
      });
      this.watcher.on('error', () => {});
    } catch (e) {}
    this.timer = setInterval(() => this.kick(0), 30000);
    this.kick(500);
  }
  stop() { try { this.watcher && this.watcher.close(); } catch (e) {} this.watcher = null; clearInterval(this.timer); clearTimeout(this.kickT); }
  kick(delay) { if (!this.enabled()) return; clearTimeout(this.kickT); this.kickT = setTimeout(() => this.run().catch(e => this.log('library folder', e)), delay === undefined ? 1200 : delay); }

  // ---------- reading the disk ----------
  scan() {
    const root = this.root(), dirs = {}, files = {}, busyFiles = {}, now = Date.now();
    let busy = false;
    const stat = p => { try { return fs.statSync(p, { bigint: true }); } catch (e) { return null; } };
    const walk = (rel, depth) => {
      let names = []; try { names = fs.readdirSync(path.join(root, rel)); } catch (e) { return; }
      for (const n of names) {
        if (IGNORE.test(n)) continue;
        const r = rel ? rel + '/' + n : n, st = stat(path.join(root, r)); if (!st) continue;
        if (st.isDirectory()) { if (depth < MAX_DEPTH) { dirs[r] = { ino: String(st.ino), depth: depth + 1 }; walk(r, depth + 1); } }
        else {
          const mt = Number(st.mtimeMs);
          if (now - mt < this.settleMs) { busy = true; busyFiles[r] = String(st.ino); continue; }      // still being copied in / just written: next time
          files[r] = { ino: String(st.ino), size: Number(st.size), mtime: mt };
        }
      }
    };
    walk('', 0);
    return { dirs, files, busy, busyFiles, busyIno: new Set(Object.values(busyFiles)) };
  }

  // ---------- where everything should be ----------
  layout(all) {
    const { library } = all;
    const dirs = {}, used = {}, files = {};
    const unique = (parent, name, isDir) => { const u = used[parent] || (used[parent] = new Set()); const ext = isDir ? '' : path.extname(name), base = isDir ? name : name.slice(0, name.length - ext.length); let n = name, i = 2; while (u.has(n.toLowerCase())) n = base + ' (' + (i++) + ')' + ext; u.add(n.toLowerCase()); return parent ? parent + '/' + n : n; };
    const folderOf = {};
    // Folders can sit inside other folders: their directories nest the same way
    const real = (library.folders || []).filter(f => !f.type), byId = Object.fromEntries(real.map(f => [f.id, f]));
    const place = (f, trail) => {
      if (folderOf[f.id] !== undefined) return folderOf[f.id];
      const par = f.parentId && byId[f.parentId] && !trail.has(f.parentId) ? place(byId[f.parentId], new Set([...trail, f.id])) : '';
      return (folderOf[f.id] = dirs['f:' + f.id] = unique(par, safe(f.name, f.id), true));
    };
    for (const f of real) place(f, new Set([f.id]));
    return { dirs, files, unique, folderOf };
  }
  fileName(d, entry) {
    const ext = entry && entry.kind === 'own' ? path.extname(entry.rel) : d.type === 'media' && MEDIA_KINDS.includes(d.kind) && d.file ? path.extname(d.file) : '.bpres';
    return safe(d.name, d.id) + ext;
  }

  async run() {
    if (this.running) { this.again = true; return; }
    this.running = true;
    try { await this.syncOnce(); }
    finally { this.running = false; if (this.again) { this.again = false; this.kick(800); } }
  }

  async syncOnce() {
    const root = this.root(); fs.mkdirSync(root, { recursive: true });
    let mf = readJSON(this.mfFile(), { dirs: {}, files: {}, pending: {} });
    // The old layout (Library/<Workspace>/<Folder>) is moved aside once; the new flat layout is written fresh.
    if (Object.keys(mf.dirs || {}).some(k => k.startsWith('ws:'))) {
      try {
        const dest = this.store.p('bin', 'Library (old layout) ' + new Date().toISOString().slice(0, 10) + ' ' + Date.now().toString(36));
        fs.mkdirSync(path.dirname(dest), { recursive: true }); this.ownWriteAt = Date.now(); fs.renameSync(root, dest); fs.mkdirSync(root, { recursive: true });
        this.log('library folder: moved the old layout aside to ' + dest);
      } catch (e) { this.log('library folder: could not move the old layout aside', e); this.kick(5000); return; }
      mf = { dirs: {}, files: {}, pending: {} };
    }
    mf.dirs = mf.dirs || {}; mf.files = mf.files || {}; mf.pending = mf.pending || {};
    // Folders deleted in ClearStage that couldn't be removed from disk yet (e.g. open in File Explorer).
    // They must never come back as "new" folders; they're removed as soon as Windows lets go of them.
    mf.removed = mf.removed || {};
    let retry = false;
    const disk = this.scan();
    let all = this.store.loadAll();
    const patch = { docs: [], removeDocs: [], folders: [], removeFolders: [] };
    let libChanged = false;
    const lib = all.library; lib.folders = lib.folders || [];
    const firstRun = !Object.keys(mf.dirs).length && !Object.keys(mf.files).length;

    const byIno = (map, ino) => Object.keys(map).find(r => map[r].ino === ino);
    const folderAt = rel => { const k = Object.keys(mf.dirs).find(k => k.startsWith('f:') && mf.dirs[k].rel.toLowerCase() === String(rel).toLowerCase()); return k ? k.slice(2) : null; };
    // The deepest Library folder a path is in (e.g. "Songs/Christmas/Carol.pptx" -> Christmas)
    const folderFor = rel => { const parts = String(rel).split('/'); for (let i = parts.length - 1; i > 0; i--) { const id = folderAt(parts.slice(0, i).join('/')); if (id) return id; } return null; };
    const folderById = id => lib.folders.find(x => x.id === id);
    const fixedFolder = f => !!(f && f.locked);                                // locked: can't be renamed or removed from File Explorer
    const lockedDoc = d => { const f = d && d.folderId && folderById(d.folderId); return !!(f && f.locked); };

    // Safety: count items whose files vanished (not moved). Lots at once = probably a mistake.
    const inos = new Set(Object.values(disk.files).map(f => f.ino));
    const isBusy = e => disk.busyFiles[e.rel] !== undefined || disk.busyIno.has(e.ino);
    // Folders deleted on purpose in File Explorer (gone, not renamed or moved) take their files with them;
    // those files don't count as "disappearing". If every folder vanished at once, though, something is wrong
    // (a drive or OneDrive hiccup), so nothing is deleted.
    const dirInos = new Set(Object.values(disk.dirs).map(d => d.ino));
    const deletedDirs = Object.values(mf.dirs).filter(e => e && !disk.dirs[e.rel] && !dirInos.has(e.ino)).map(e => e.rel);
    const inDeletedDir = rel => deletedDirs.some(r => rel.startsWith(r + '/'));
    const goneAll = Object.entries(mf.files).filter(([id, e]) => all.docs[id] && !disk.files[e.rel] && !inos.has(e.ino) && !isBusy(e));
    const gone = goneAll.filter(([, e]) => !inDeletedDir(e.rel)).length;
    const total = Object.keys(mf.files).length;
    const allDirsGone = Object.keys(mf.dirs).length >= 2 && deletedDirs.length === Object.keys(mf.dirs).length;
    this.guard = !firstRun && ((gone >= 5 && gone > total * 0.3) || allDirsGone);
    if (this.guard) { this.log('library folder: ' + gone + ' of ' + total + ' files disappeared at once - putting them back instead of deleting'); if (this.onWarn) this.onWarn(gone); }
    if (!firstRun && !this.guard) {
      // 1. Folders changed in File Explorer
      for (const k of Object.keys(mf.dirs).filter(k => k.startsWith('f:')).sort((a, b) => mf.dirs[a].rel.split('/').length - mf.dirs[b].rel.split('/').length)) {   // outer folders first
        const e = mf.dirs[k], id = k.slice(2), f = lib.folders.find(x => x.id === id); if (!f || !mf.dirs[k]) continue;
        if (disk.dirs[e.rel]) continue;
        const moved = e.ino && e.ino !== '0' ? byIno(disk.dirs, e.ino) : null;
        if (fixedFolder(f)) {   // locked / Backgrounds: put back under its own name below (deleted files are written again)
          if (moved) { for (const fe of [...Object.values(mf.files), ...Object.values(mf.dirs).filter(x => x !== e)]) if (fe.rel.startsWith(e.rel + '/')) fe.rel = moved + fe.rel.slice(e.rel.length); e.rel = moved; }
          continue;
        }
        if (moved) {
          const slash = moved.lastIndexOf('/'), parentRel = slash > 0 ? moved.slice(0, slash) : '';
          f.name = moved.slice(slash + 1);
          const pid = parentRel ? folderAt(parentRel) : null;
          if (pid && pid !== f.id) f.parentId = pid; else delete f.parentId;
          const oldRel = e.rel;
          for (const fe of [...Object.values(mf.files), ...Object.values(mf.dirs).filter(x => x !== e)]) if (fe.rel.startsWith(oldRel + '/')) fe.rel = moved + fe.rel.slice(oldRel.length);   // its files and folders moved with it
          e.rel = moved; patch.folders.push(f); libChanged = true;
        } else {
          // Deleted in File Explorer: it leaves ClearStage too. The folder, the folders inside it and their items go
          // to ClearStage's Recycle bin together (Windows' Recycle Bin also has the files).
          const ids = new Set([id]); let grew = true;
          while (grew) { grew = false; for (const x of lib.folders) if (!x.type && x.parentId && ids.has(x.parentId) && !ids.has(x.id)) { ids.add(x.id); grew = true; } }
          const subs = lib.folders.filter(x => ids.has(x.id) && x.id !== id);
          const docs = Object.values(all.docs).filter(d => d.scope === 'library' && ids.has(d.folderId));
          const used = d => Object.values(all.playlists || {}).some(p => (p.entries || []).some(en => en.docId === d.id));
          const binned = [];
          for (const d of docs) {
            if (used(d)) { d.scope = 'playlist'; delete d.folderId; this.store.saveDoc(d); patch.docs.push(d); }      // still in a playlist: keep it there
            else { binned.push(d); try { fs.unlinkSync(this.store.p('docs', d.id + '.json')); } catch (er) {} this.store.tombstone('docs/' + d.id + '.json'); patch.removeDocs.push(d.id); delete all.docs[d.id]; }
            delete mf.files[d.id];
          }
          this.store.binPut('folder', Object.assign({}, f, { __docs: binned, __subfolders: subs }), f.name);
          lib.folders = lib.folders.filter(x => !ids.has(x.id)); for (const x of ids) { patch.removeFolders.push(x); delete mf.dirs['f:' + x]; }
          libChanged = true;
          this.log('library folder: "' + f.name + '" was deleted in File Explorer - moved to the Recycle bin with ' + binned.length + ' item(s)');
        }
      }
      // 2. New folders made in File Explorer
      for (const rel of Object.keys(disk.dirs).sort((a, b) => disk.dirs[a].depth - disk.dirs[b].depth)) {
        const ino = disk.dirs[rel].ino, realIno = ino && ino !== '0';   // some drives report no file id: then go by name only
        if (Object.values(mf.dirs).some(e => e.rel === rel || (realIno && e.ino === ino))) continue;
        if (mf.removed[rel] || Object.keys(mf.removed).some(r => rel.startsWith(r + '/'))) continue;
        const slash = rel.lastIndexOf('/'), parentRel = slash > 0 ? rel.slice(0, slash) : '';
        const pid = parentRel ? folderAt(parentRel) : null;
        if (parentRel && !pid) continue;                // inside something that isn't a Library folder
        const f = Object.assign({ id: M.uid('f'), name: rel.slice(slash + 1) }, pid ? { parentId: pid } : {});   // shows in every workspace
        lib.folders.push(f); patch.folders.push(f); libChanged = true;
        mf.dirs['f:' + f.id] = { rel, ino: disk.dirs[rel].ino };
      }
      if (libChanged) { this.store.saveLibrary(lib); }
      // 3. Files renamed, moved or deleted in File Explorer
      for (const id of Object.keys(mf.files)) {
        const e = mf.files[id], d = all.docs[id]; if (!d) continue;
        if (!disk.files[e.rel] && isBusy(e)) continue;     // being written right now: look again next time
        const cur = disk.files[e.rel];
        if (cur && cur.ino === e.ino && e.kind !== 'json' && e.size !== undefined && (cur.size !== e.size || Math.abs(cur.mtime - (e.mtime || 0)) > 2000)) {
          // Edited in another program: take the new version (only this Library item changes)
          try {
            const abs = path.join(root, e.rel);
            if (e.kind === 'media') { d.file = await this.importer.copyIn(abs); }
            else { const res = await this.importer.importFiles([abs], { scope: 'library', library: lib, pptxMode: (this.store.settings.importDefaults || {}).pptxMode }); const n = (res.docs || [])[0]; if (n) { d.slides = n.slides; d.groups = n.groups; if (n.sourceFile) d.sourceFile = n.sourceFile; } }
            this.store.saveDoc(d); patch.docs.push(d); e.size = cur.size; e.mtime = cur.mtime;
          } catch (er) { this.log('library folder update', er); }
          continue;
        }
        if (cur && cur.ino === e.ino) continue;
        const moved = disk.files[e.rel] ? e.rel : byIno(disk.files, e.ino);
        if (lockedDoc(d)) {           // in a locked folder: renamed / moved / deleted files are put back below
          if (moved) { e.rel = moved; e.ino = disk.files[moved].ino; }
          continue;
        }
        if (moved) {
          const parts = moved.split('/'), base = parts[parts.length - 1].replace(/\.[^.]+$/, '');
          if (parts.length === 1) d.folderId = null;
          else { const fid = folderFor(moved); if (fid) { d.folderId = fid; delete d.workspaces; } }
          d.name = base; this.store.saveDoc(d); patch.docs.push(d);
          e.rel = moved; e.ino = disk.files[moved].ino;
        } else {
          this.store.binPut('item', d, d.name); try { fs.unlinkSync(this.store.p('docs', id + '.json')); } catch (er) {}
          this.store.tombstone('docs/' + id + '.json');
          patch.removeDocs.push(id); delete mf.files[id]; delete all.docs[id];
        }
      }
    }
    // 4. New files dropped in through File Explorer: import them
    const known = new Set(Object.values(mf.files).map(e => e.rel)), knownIno = new Set(Object.values(mf.files).map(e => e.ino));
    const toImport = [];
    mf.ignored = mf.ignored || {};
    if (firstRun) for (const rel of Object.keys(disk.files)) mf.ignored[rel] = disk.files[rel].ino;   // anything already there before
    for (const rel of Object.keys(disk.files)) {
      if (this.guard) break;
      if (known.has(rel) || knownIno.has(disk.files[rel].ino) || mf.pending[rel] || mf.ignored[rel] === disk.files[rel].ino) continue;
      if (Object.keys(mf.removed).some(r => rel.startsWith(r + '/'))) continue;
      const parts = rel.split('/');
      let folderId = null, workspaces;
      if (parts.length > 1) { folderId = folderFor(rel); if (!folderId) continue; }    // folder not known yet: next time
      toImport.push({ rel, folderId, workspaces });
    }
    const pdfs = [];
    let added = 0;
    for (let n = 0; n < toImport.length; n++) {
      const it = toImport[n];
      const abs = path.join(root, it.rel), ext = path.extname(abs).toLowerCase();
      const fileProg = p => this.onProgress({ i: n, total: toImport.length, name: path.basename(abs), frac: p.frac, stage: p.stage });
      fileProg({ frac: 0, stage: 'Adding' });
      try {
        let docs = [];
        if (ext === '.bpres') {
          const src = readJSON(abs, null); if (!src || !src.slides) continue;
          const d = Object.assign({}, src, { id: M.uid('d'), scope: 'library', folderId: it.folderId, created: Date.now() });
          docs = [d];
        } else {
          const res = await this.importer.importFiles([abs], { scope: 'library', folderId: it.folderId, library: lib, defaults: this.store.settings.importDefaults, pptxMode: (this.store.settings.importDefaults || {}).pptxMode }, fileProg);
          docs = res.docs || [];
          if ((res.pdfs || []).length) { pdfs.push({ path: abs, folderId: it.folderId, workspaces: it.workspaces }); mf.pending[it.rel] = { ino: disk.files[it.rel].ino, at: Date.now(), name: path.basename(abs).replace(/\.[^.]+$/, ''), folderId: it.folderId }; }
        }
        for (const d of docs) {
          d.scope = 'library'; d.folderId = it.folderId || null; if (it.workspaces) d.workspaces = it.workspaces; else delete d.workspaces;
          this.store.saveDoc(d); patch.docs.push(d); all.docs[d.id] = d;
          const isMedia = d.type === 'media' && MEDIA_KINDS.includes(d.kind);
          const st0 = disk.files[it.rel];
          if (isMedia) {
            mf.files[d.id] = { rel: it.rel, ino: st0.ino, kind: 'media', size: st0.size, mtime: st0.mtime };
          } else if (ext === '.bpres') {
            mf.files[d.id] = { rel: it.rel, ino: disk.files[it.rel].ino, kind: 'json', written: d.modified };
          } else mf.files[d.id] = { rel: it.rel, ino: st0.ino, kind: 'own', size: st0.size, mtime: st0.mtime };
        }
        added += docs.length;
      } catch (e) { this.log('library folder import', e); }
      fileProg({ frac: 1 });
    }
    if (toImport.length) this.onProgress({ done: true, message: added ? 'Added ' + added + ' item' + (added === 1 ? '' : 's') + ' from the Library folder' : 'Nothing new to add' });
    if (pdfs.length && this.onPdfs) this.onPdfs(pdfs);

    // 5. Make the folders match ClearStage
    all = this.store.loadAll();
    const L = this.layout(all);
    // workspace + folder directories (rename when the name changed)
    for (const key of Object.keys(L.dirs)) {
      const want = L.dirs[key], had = mf.dirs[key], absWant = path.join(root, want);
      if (had && had.rel !== want && fs.existsSync(path.join(root, had.rel)) && !fs.existsSync(absWant)) {
        try { this.ownWriteAt = Date.now(); fs.mkdirSync(path.dirname(absWant), { recursive: true }); fs.renameSync(path.join(root, had.rel), absWant); for (const fe of Object.values(mf.files)) if (fe.rel.startsWith(had.rel + '/')) fe.rel = want + fe.rel.slice(had.rel.length); for (const de of Object.values(mf.dirs)) if (de.rel.startsWith(had.rel + '/')) de.rel = want + de.rel.slice(had.rel.length); }
        catch (e) { retry = true; continue; }      // in use (e.g. open in File Explorer): keep the old name for now, try again shortly
      }
      if (!fs.existsSync(absWant)) { this.ownWriteAt = Date.now(); fs.mkdirSync(absWant, { recursive: true }); }
      mf.dirs[key] = { rel: want, ino: this.inoOf(absWant) };
    }
    // folders deleted in ClearStage: the whole folder goes (to the Windows Recycle Bin), whatever is left in it
    for (const key of Object.keys(mf.dirs)) {
      if (L.dirs[key]) continue;
      const rel = mf.dirs[key].rel;
      // anything still wanted inside (e.g. an item used by a playlist that was moved out) is written to its new place below
      for (const [id, fe] of Object.entries(mf.files)) if (fe.rel.startsWith(rel + '/')) delete mf.files[id];
      mf.removed[rel] = Date.now();
      delete mf.dirs[key];
    }
    for (const rel of Object.keys(mf.removed)) {
      const abs = path.join(root, rel);
      if (!fs.existsSync(abs)) { delete mf.removed[rel]; continue; }
      // a folder with this name is wanted again (made again in ClearStage): keep it
      if (Object.values(mf.dirs).some(d => d.rel === rel)) { delete mf.removed[rel]; continue; }
      this.ownWriteAt = Date.now();
      if (await this.removeDir(abs)) delete mf.removed[rel];
      else if (Date.now() - mf.removed[rel] > 5 * 60 * 1000) { delete mf.removed[rel]; this.log('library folder: couldn’t remove ' + rel + ' - showing it again'); }   // still there: the app should show what's on disk
      else retry = true;
    }
    // items
    const libDocs = Object.values(all.docs).filter(d => d.scope === 'library');
    const wantRel = {};
    for (const d of libDocs) {
      const parent = d.folderId && L.folderOf[d.folderId] ? L.folderOf[d.folderId] : '';
      if (parent && !fs.existsSync(path.join(root, parent))) { this.ownWriteAt = Date.now(); fs.mkdirSync(path.join(root, parent), { recursive: true }); }
      // A PDF handed to the app earlier: adopt its file once the presentation exists
      if (!mf.files[d.id]) { const pk = Object.keys(mf.pending).find(r => mf.pending[r].name === d.name && (mf.pending[r].folderId || null) === (d.folderId || null)); if (pk) { mf.files[d.id] = { rel: pk, ino: mf.pending[pk].ino, kind: 'own' }; delete mf.pending[pk]; } }
      wantRel[d.id] = L.unique(parent, this.fileName(d, mf.files[d.id]), false);
    }
    for (const d of libDocs) {
      const want = wantRel[d.id], e = mf.files[d.id], absWant = path.join(root, want);
      try {
        // A file kept in a sub-folder of the right Library folder can stay where it is
        const okWhere = e && e.rel !== want && want.includes('/') && path.basename(e.rel) === path.basename(want) && folderFor(e.rel) === d.folderId && e.rel.startsWith(want.slice(0, want.lastIndexOf('/')) + '/');
        if (e && fs.existsSync(path.join(root, e.rel))) {
          if (e.rel !== want && !okWhere) { this.ownWriteAt = Date.now(); try { fs.renameSync(path.join(root, e.rel), absWant); e.rel = want; } catch (er) { retry = true; continue; } }
          if (e.kind === 'json' && (d.modified || 0) > (e.written || 0)) { this.ownWriteAt = Date.now(); this.writeJson(d, absWant); e.written = d.modified; }
          if (e.kind === 'media' && d.file && e.file && e.file !== d.file) { this.ownWriteAt = Date.now(); fs.unlinkSync(absWant); await this.place(this.store.p('media', d.file), absWant); }
        } else {
          this.ownWriteAt = Date.now();
          if (d.type === 'media' && MEDIA_KINDS.includes(d.kind) && d.file && fs.existsSync(this.store.p('media', d.file))) { await this.place(this.store.p('media', d.file), absWant); mf.files[d.id] = { rel: want, kind: 'media' }; }
          else { this.writeJson(d, absWant); mf.files[d.id] = { rel: want, kind: 'json', written: d.modified }; }
        }
        const stw = this.statOf(absWant); Object.assign(mf.files[d.id], { ino: stw.ino, size: stw.size, mtime: stw.mtime }); if (d.type === 'media') mf.files[d.id].file = d.file;
      } catch (er) { this.log('library folder write', er); }
    }
    // items removed from the Library in ClearStage
    for (const id of Object.keys(mf.files)) {
      if (all.docs[id] && all.docs[id].scope === 'library') continue;
      const fe = mf.files[id];
      // Gone from the Library (deleted, or kept only by a playlist): its file leaves the Library folder too
      try { this.ownWriteAt = Date.now(); if (fs.existsSync(path.join(root, fe.rel))) fs.unlinkSync(path.join(root, fe.rel)); }
      catch (e) { retry = true; continue; }      // open in another program: try again shortly
      delete mf.files[id];
    }
    for (const r of Object.keys(mf.pending)) if (Date.now() - mf.pending[r].at > 10 * 60 * 1000) delete mf.pending[r];
    fs.writeFileSync(this.mfFile(), JSON.stringify(mf));
    if (disk.busy || retry) this.kick(retry ? 5000 : 3000);
    if (patch.docs.length || patch.removeDocs.length || patch.folders.length || patch.removeFolders.length) {
      if (this.onPatch) this.onPatch(patch);
      if (this.onChanged) this.onChanged();
    }
  }

  // Remove a whole folder: Windows Recycle Bin when possible, otherwise ClearStage's own bin folder.
  // "Check the Library folder now": anything still on disk that ClearStage was trying to remove comes back
  rescan() {
    let mf; try { mf = JSON.parse(fs.readFileSync(this.mfFile(), 'utf8')); } catch (e) { mf = null; }
    if (mf && mf.removed) { for (const rel of Object.keys(mf.removed)) if (fs.existsSync(path.join(this.root(), rel))) delete mf.removed[rel]; fs.writeFileSync(this.mfFile(), JSON.stringify(mf)); }
    this.kick(0);
  }
  async removeDir(abs) {
    try { if (this.trash) { await this.trash(abs); if (!fs.existsSync(abs)) return true; } } catch (e) {}
    try {
      const dest = this.store.p('bin', 'library-folders', path.basename(abs) + ' ' + Date.now());
      fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.renameSync(abs, dest); return true;
    } catch (e) { return false; }
  }
  inoOf(p) { try { return String(fs.statSync(p, { bigint: true }).ino); } catch (e) { return ''; } }
  statOf(p) { try { const st = fs.statSync(p, { bigint: true }); return { ino: String(st.ino), size: Number(st.size), mtime: Number(st.mtimeMs) }; } catch (e) { return {}; } }
  writeJson(d, abs) { const c = Object.assign({}, d); delete c.id; delete c.scope; delete c.folderId; delete c.workspaces; fs.writeFileSync(abs, JSON.stringify(Object.assign({ betterpresenter: 1 }, c), null, 1)); }
  // A real copy of the stored file (not a link), so editing it can never change the original.
  async place(src, dst) { fs.mkdirSync(path.dirname(dst), { recursive: true }); const tmp = dst + '.part'; await fsp.copyFile(src, tmp); fs.renameSync(tmp, dst); }
}

// Where a folder or item lives in the Library folder (null if it isn't there yet)
LibraryMirror.prototype.pathOf = function (kind, id) {
  const mf = readJSON(this.mfFile(), { dirs: {}, files: {} });
  const e = kind === 'folder' ? (mf.dirs || {})['f:' + id] : (mf.files || {})[id];
  return e ? path.join(this.root(), e.rel) : null;
};
LibraryMirror.prototype.status = function () { return { root: this.root(), guard: !!this.guard, enabled: this.enabled() }; };
module.exports = { LibraryMirror };
