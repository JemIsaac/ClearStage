// Library backups that live OFF this PC: in the shared ClearStage folder (usually OneDrive),
//
//   <ClearStage folder>\Library backups\<PC name>\
//       Library 2026-11-24.json      one snapshot per day (folders, themes, every Library item), kept 30 days
//       media\                       the pictures, videos and files those items use (copied once, never changed)
//
// If this PC dies, another PC can restore the Library from here (Settings > Backups & data).
// Restoring only ADDS what is missing - nothing you have now is removed or overwritten.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

const KEEP_DAYS = 30, KEEP_MIN = 5;
const safe = s => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 60) || 'This PC';
const day = (t = Date.now()) => { const d = new Date(t), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };

class LibraryBackup {
  constructor({ store, log, sourceDir }) { this.store = store; this.log = log || (() => {}); this.sourceDir = sourceDir; this.lastSig = ''; this.busy = false; }
  pcName() { return safe((this.store.settings.shared || {}).pcName || os.hostname()); }
  // Root holding every PC's Library backups
  root() {
    const custom = this.store.settings.libraryBackupDir;
    if (custom) return custom;
    const src = this.sourceDir && this.sourceDir();
    return src ? path.join(src, 'Library backups') : null;
  }
  dir() { const r = this.root(); return r ? path.join(r, this.pcName()) : null; }

  libraryContent() {
    const all = this.store.loadAll();
    const docs = Object.values(all.docs).filter(d => d.scope === 'library');
    const lib = all.library;
    return { library: { folders: lib.folders || [], themes: lib.themes || [], defaultThemeId: lib.defaultThemeId, campuses: (lib.campuses || []).map(c => ({ id: c.id, name: c.name })) }, docs };
  }
  // Every stored media file a piece of content mentions (pictures, videos, PowerPoint originals, thumbnails…)
  mediaUsed(json) {
    let names = []; try { names = fs.readdirSync(this.store.p('media')); } catch (e) {}
    return names.filter(n => n.length > 6 && json.includes(n));
  }

  async run(force) {
    if (this.busy) return this.status();
    const dir = this.dir(); if (!dir) return this.status();
    this.busy = true;
    try {
      const content = this.libraryContent();
      const json = JSON.stringify(content);
      const sig = content.docs.length + ':' + json.length + ':' + content.docs.reduce((a, d) => Math.max(a, d.modified || 0), 0) + ':' + (content.library.folders.length);
      const snap = path.join(dir, 'Library ' + day() + '.json');
      if (!force && sig === this.lastSig && fs.existsSync(snap)) return this.status();
      fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
      // media first, so a snapshot never points at something not yet copied
      let copied = 0;
      for (const n of this.mediaUsed(json)) {
        const dst = path.join(dir, 'media', n);
        if (fs.existsSync(dst)) continue;
        try { await fsp.copyFile(this.store.p('media', n), dst + '.part'); fs.renameSync(dst + '.part', dst); copied++; } catch (e) { this.log('library backup media', e); }
      }
      const tmp = snap + '.part';
      fs.writeFileSync(tmp, JSON.stringify(Object.assign({ betterpresenterLibrary: 1, pc: this.pcName(), at: Date.now(), items: content.docs.length }, content)));
      fs.renameSync(tmp, snap);
      this.lastSig = sig; this.lastAt = Date.now(); this.lastError = null;
      this.prune(dir);
      if (copied) this.log('library backup: copied ' + copied + ' media file(s)');
    } catch (e) { this.lastError = e.message; this.log('library backup', e); }
    finally { this.busy = false; }
    return this.status();
  }
  prune(dir) {
    const snaps = this.snapshotsIn(dir);
    const cutoff = Date.now() - KEEP_DAYS * 864e5;
    snaps.slice(KEEP_MIN).filter(s => s.mtime < cutoff).forEach(s => { try { fs.unlinkSync(s.file); } catch (e) {} });
  }
  snapshotsIn(dir) {
    let names = []; try { names = fs.readdirSync(dir); } catch (e) {}
    return names.filter(n => /^Library \d{4}-\d\d-\d\d\.json$/.test(n)).map(n => { const f = path.join(dir, n); let m = 0; try { m = fs.statSync(f).mtimeMs; } catch (e) {} return { file: f, name: n, day: n.slice(8, 18), mtime: m }; }).sort((a, b) => b.day.localeCompare(a.day));
  }
  // All snapshots from every PC (newest first), so a new PC can restore another PC's Library
  list() {
    const root = this.root(); if (!root) return [];
    let pcs = []; try { pcs = fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch (e) {}
    const out = [];
    for (const pc of pcs) for (const s of this.snapshotsIn(path.join(root, pc))) {
      let items = null; try { const head = fs.readFileSync(s.file, 'utf8').slice(0, 300); const m = head.match(/"items":(\d+)/); if (m) items = +m[1]; } catch (e) {}
      out.push({ pc, file: s.file, day: s.day, at: s.mtime, items, mine: pc === this.pcName() });
    }
    return out.sort((a, b) => (b.mine - a.mine) || b.day.localeCompare(a.day));
  }
  status() { return { dir: this.dir(), root: this.root(), lastAt: this.lastAt || 0, error: this.lastError || null, busy: this.busy }; }

  // Bring back what's missing. Returns a patch for the open window.
  async restore(file) {
    const root = this.root();
    if (!root || !path.resolve(file).startsWith(path.resolve(root))) throw new Error('That backup is not in the Library backups folder');
    const snap = readJSON(file);
    if (!snap || !snap.betterpresenterLibrary) throw new Error('That file is not a ClearStage Library backup');
    const mediaDir = path.join(path.dirname(file), 'media');
    const all = this.store.loadAll(), lib = all.library;
    lib.folders = lib.folders || []; lib.themes = lib.themes || [];
    const patch = { docs: [], folders: [], themes: [] };
    const csIds = new Set((lib.campuses || []).map(c => c.id));
    for (const f of snap.library.folders || []) {
      if (lib.folders.some(x => x.id === f.id)) continue;
      const nf = Object.assign({}, f);
      if (Array.isArray(nf.workspaces) && !nf.workspaces.some(w => csIds.has(w))) delete nf.workspaces;   // workspace not on this PC: show everywhere
      lib.folders.push(nf); patch.folders.push(nf);
    }
    for (const t of snap.library.themes || []) if (!lib.themes.some(x => x.id === t.id)) { lib.themes.push(t); patch.themes.push(t); }
    let media = 0;
    for (const d of snap.docs || []) {
      if (all.docs[d.id]) continue;
      const nd = Object.assign({}, d);
      if (Array.isArray(nd.workspaces) && !nd.workspaces.some(w => csIds.has(w))) delete nd.workspaces;
      this.store.saveDoc(nd); patch.docs.push(nd);
    }
    let names = []; try { names = fs.readdirSync(mediaDir); } catch (e) {}
    const json = JSON.stringify(patch);
    fs.mkdirSync(this.store.p('media'), { recursive: true });
    for (const n of names) {
      if (!json.includes(n)) continue;
      const dst = this.store.p('media', n);
      if (fs.existsSync(dst)) continue;
      try { await fsp.copyFile(path.join(mediaDir, n), dst); media++; } catch (e) { this.log('library restore media', e); }
    }
    if (patch.folders.length || patch.themes.length) this.store.saveLibrary(lib);
    return { patch, counts: { items: patch.docs.length, folders: patch.folders.length, themes: patch.themes.length, media } };
  }
}

module.exports = { LibraryBackup };
