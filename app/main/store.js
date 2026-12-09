const fs = require('fs');
const path = require('path');

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}

const BG_FOLDER = 'folder-backgrounds', BG_NAME = 'Backgrounds', BG_STOCK = 'folder-bg-stock', BG_STOCK_NAME = 'STOCK', BG_PHOTOS = 'folder-bg-stock-photos', BG_VIDEOS = 'folder-bg-stock-videos';

const DEFAULT_LIBRARY = () => ({
  folders: [],
  templates: [],
  themes: [
    {
      id: 'theme-arden', name: 'Standard',
      background: { color: '#0b1f3a' },
      text: { font: 'Segoe UI', size: 84, color: '#ffffff', bold: true, align: 'center', valign: 'middle', shadow: true },
      box: { x: 120, y: 140, w: 1680, h: 800 }
    },
    {
      id: 'theme-lyrics', name: 'Lyrics',
      background: { color: '#000000' },
      text: { font: 'Segoe UI', size: 80, color: '#ffffff', bold: true, align: 'center', valign: 'middle', shadow: true, lineHeight: 1.3 },
      box: { x: 140, y: 150, w: 1640, h: 780 }
    },
    {
      id: 'theme-lyrics-lower', name: 'Lyrics – Lower third',
      background: { color: '#000000' },
      text: { font: 'Segoe UI', size: 64, color: '#ffffff', bold: true, align: 'center', valign: 'bottom', shadow: true, lineHeight: 1.2 },
      box: { x: 120, y: 620, w: 1680, h: 380 }
    },
    {
      id: 'theme-scripture', name: 'Scripture',
      background: { color: '#14233d' },
      text: { font: 'Georgia', size: 64, color: '#ffffff', bold: false, align: 'left', valign: 'middle', shadow: true },
      box: { x: 160, y: 120, w: 1600, h: 780 }
    }
  ],
  defaultThemeId: 'theme-arden',
  songThemeId: 'theme-lyrics',
  scriptureThemeId: 'theme-scripture',
  campuses: [],
  plugins: { installed: ['wheel'], disabled: [] },
  logo: null,
  ccliLicence: '',
  modified: 0
});

const DEFAULT_SETTINGS = () => ({
  dataDir: null,
  outputDisplayId: null,
  outputWindowed: false,
  transition: { type: 'cut' },
  importDefaults: { pptxMode: 'exact', imageSeconds: 0, videoLoop: false, scale: 'fit', audioEnd: 'stop' },
  keymap: null,
  remote: { enabled: true, port: 8765, pin: '' },
  bible: { translation: 'KJV', esvKey: '', apiBibleKey: '', apiBibleIds: {} },
  mask: { top: 0, right: 0, bottom: 0, left: 0, radius: 0 },
  advanced: false,
  uiScale: 1,
  campus: null,
  campusSettings: {},
  gridSize: 220
});

class Store {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsFile = path.join(userDataDir, 'settings.json');
    this.fresh = !fs.existsSync(this.settingsFile);
    this.settings = Object.assign(DEFAULT_SETTINGS(), readJSON(this.settingsFile, {}));
    this.dataDir = this.settings.dataDir || path.join(userDataDir, 'Data');
    this.ensureDirs();
  }
  ensureDirs() {
    for (const d of ['docs', 'playlists', 'media', 'thumbs', 'backups', 'tmp']) fs.mkdirSync(path.join(this.dataDir, d), { recursive: true });
  }
  p(...parts) { return path.join(this.dataDir, ...parts); }

  loadAll() {
    const library = Object.assign(DEFAULT_LIBRARY(), readJSON(this.p('library.json'), {}));
    const ly = (library.themes || []).find(t => t.id === 'theme-lyrics');
    if (ly && ly.name === 'Lyrics – Lower' && ly.text && ly.text.valign === 'bottom' && ly.box && ly.box.y === 560 && ly.box.h === 440) {
      const d = DEFAULT_LIBRARY().themes;
      Object.assign(ly, JSON.parse(JSON.stringify(d.find(t => t.id === 'theme-lyrics'))), { background: ly.background });
      if (!library.themes.some(t => t.id === 'theme-lyrics-lower')) library.themes.splice(library.themes.indexOf(ly) + 1, 0, d.find(t => t.id === 'theme-lyrics-lower'));
      this.saveLibrary(library);
    }
    library.folders = library.folders || [];
    if (!library.bgFolderMade) {
      if (!library.folders.some(f => f.id === BG_FOLDER)) library.folders.push({ id: BG_FOLDER, name: BG_NAME, builtin: true });
      library.bgFolderMade = true; this.saveLibrary(library);
    }
    if (!fs.existsSync(this.p('library.json'))) this.saveLibrary(library);
    const docs = {}, playlists = {};
    for (const f of fs.readdirSync(this.p('docs'))) {
      if (!f.endsWith('.json')) continue;
      const d = readJSON(this.p('docs', f), null); if (d && d.id) docs[d.id] = d;
    }
    for (const f of fs.readdirSync(this.p('playlists'))) {
      if (!f.endsWith('.json')) continue;
      const d = readJSON(this.p('playlists', f), null); if (d && d.id) playlists[d.id] = d;
    }
    return { library, docs, playlists, settings: this.settings, dataDir: this.dataDir };
  }
  saveLibrary(lib) {
    const old = readJSON(this.p('library.json'), null);
    if (old) {
      const gone = [];
      for (const kind of ['folders', 'themes']) {
        const now = new Set((lib[kind] || []).map(x => x.id));
        for (const x of old[kind] || []) if (x && x.id && !now.has(x.id)) gone.push(kind + '/' + x.id);
      }
      if (gone.length) { const f = this.p('deleted.json'), t = readJSON(f, {}); for (const k of gone) t[k] = Date.now(); writeAtomic(f, JSON.stringify(t)); }
    }
    lib.modified = Date.now(); writeAtomic(this.p('library.json'), JSON.stringify(lib, null, 1));
  }
  saveDoc(doc) { doc.modified = Date.now(); writeAtomic(this.p('docs', doc.id + '.json'), JSON.stringify(doc)); }
  deleteDoc(id, noBin) {
    const d = readJSON(this.p('docs', id + '.json'), null);
    if (d && !noBin) this.binPut('item', d, d.name);
    this.tombstone('docs/' + id + '.json'); try { fs.unlinkSync(this.p('docs', id + '.json')); } catch (e) {}
  }
  savePlaylist(pl, opts) {
    const rel = 'playlists/' + pl.id + '.json';
    if (opts && opts.restore) this.untombstone(rel);
    else if (this.isTombstoned(rel)) { if (this.onRefused) this.onRefused('playlist', pl); return false; }
    pl.modified = Date.now(); writeAtomic(this.p('playlists', pl.id + '.json'), JSON.stringify(pl)); return true;
  }
  isTombstoned(rel) { try { return !!readJSON(this.p('deleted.json'), {})[rel]; } catch (e) { return false; } }
  untombstone(rel) { const f = this.p('deleted.json'), t = readJSON(f, {}); if (t[rel]) { delete t[rel]; writeAtomic(f, JSON.stringify(t)); } }
  deletePlaylist(id, docs) {
    const pl = readJSON(this.p('playlists', id + '.json'), null);
    if (pl) this.binPut('playlist', Object.assign({}, pl, { __docs: docs || [] }), pl.name);
    this.tombstone('playlists/' + id + '.json'); try { fs.unlinkSync(this.p('playlists', id + '.json')); } catch (e) {}
  }
  saveSettings(s) {
    const oldDir = this.dataDir;
    this.settings = Object.assign(this.settings, s);
    writeAtomic(this.settingsFile, JSON.stringify(this.settings, null, 1));
    const newDir = this.settings.dataDir || path.join(this.userDataDir, 'Data');
    if (newDir !== oldDir) { this.dataDir = newDir; this.ensureDirs(); return true; }
    return false;
  }
  tombstone(rel) {
    const f = this.p('deleted.json');
    const t = readJSON(f, {}); t[rel] = Date.now();
    writeAtomic(f, JSON.stringify(t));
  }
  binDir() { const d = path.join(this.dataDir, 'bin'); fs.mkdirSync(d, { recursive: true }); return d; }
  binPut(kind, data, label) {
    const id = kind + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    writeAtomic(path.join(this.binDir(), id + '.json'), JSON.stringify({ id, kind, label: label || (data && data.name) || kind, deletedAt: Date.now(), data }));
    return id;
  }
  binList() {
    const out = [];
    for (const f of fs.readdirSync(this.binDir())) {
      if (!f.endsWith('.json')) continue;
      const it = readJSON(path.join(this.binDir(), f), null);
      if (it) out.push({ id: it.id, kind: it.kind, label: it.label, deletedAt: it.deletedAt, extra: it.data && it.data.entries ? it.data.entries.length + ' items' : '' });
    }
    return out.sort((a, b) => b.deletedAt - a.deletedAt);
  }
  binTake(id) {
    const f = path.join(this.binDir(), path.basename(id) + '.json');
    const it = readJSON(f, null);
    try { fs.unlinkSync(f); } catch (e) {}
    return it;
  }
  binDelete(id) { try { fs.unlinkSync(path.join(this.binDir(), path.basename(id) + '.json')); } catch (e) {} }
  binEmpty(olderThanDays) {
    const cutoff = olderThanDays ? Date.now() - olderThanDays * 864e5 : Infinity;
    for (const it of this.binList()) if (!olderThanDays || it.deletedAt < cutoff) this.binDelete(it.id);
  }

  backup(label) {
    const stamp = new Date().toISOString().slice(0, 10);
    const dir = path.join(this.dataDir, 'backups', (label || 'auto') + '-' + stamp + (label ? '-' + Date.now().toString(36) : ''));
    if (!label && fs.existsSync(dir)) return dir;
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'playlists'), { recursive: true });
    const cp = rel => { try { fs.copyFileSync(this.p(rel), path.join(dir, rel)); } catch (e) {} };
    cp('library.json');
    for (const f of fs.readdirSync(this.p('docs'))) cp('docs/' + f);
    for (const f of fs.readdirSync(this.p('playlists'))) cp('playlists/' + f);
    try { fs.copyFileSync(this.settingsFile, path.join(dir, 'settings.json')); } catch (e) {}
    const autos = fs.readdirSync(path.join(this.dataDir, 'backups')).filter(n => n.startsWith('auto-')).sort();
    for (const old of autos.slice(0, Math.max(0, autos.length - 14))) { try { fs.rmSync(path.join(this.dataDir, 'backups', old), { recursive: true, force: true }); } catch (e) {} }
    return dir;
  }

  saveSession(s) { try { writeAtomic(path.join(this.userDataDir, 'session.json'), JSON.stringify(s)); } catch (e) {} }
  loadSession() { return readJSON(path.join(this.userDataDir, 'session.json'), null); }
}

module.exports = { Store, writeAtomic, readJSON, BG_FOLDER, BG_NAME, BG_STOCK, BG_STOCK_NAME, BG_PHOTOS, BG_VIDEOS };
