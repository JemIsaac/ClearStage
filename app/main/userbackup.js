// User backups: complete copies of your content and settings, kept OUTSIDE the data folder
// (in "User Backups") so they survive a factory reset or a damaged data folder.
// Media files never change once imported, so backups hard-link them (no extra disk space) and
// only fall back to copying when that isn't possible.
//
// Also: "share setup" — a single .bpsetup file with themes, workspaces, logos, plugins and
// preferences that another PC can import.
const fs = require('fs');
const path = require('path');

const KEEP = 20;
// 'Library' is just a second view of the Library (rebuilt from the data automatically), so it isn't copied twice.
const SKIP = new Set(['backups', 'bin', 'tmp', 'thumbs', 'Library', 'library-mirror.json']);

function stamp() { const d = new Date(); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`; }
function copyTree(src, dst, linkMedia) {
  fs.mkdirSync(dst, { recursive: true });
  let files = 0, bytes = 0;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name), d = path.join(dst, ent.name);
    if (ent.isDirectory()) { const r = copyTree(s, d, linkMedia || ent.name === 'media'); files += r.files; bytes += r.bytes; }
    else if (ent.isFile()) {
      let done = false;
      if (linkMedia) { try { fs.linkSync(s, d); done = true; } catch (e) {} }
      if (!done) { fs.copyFileSync(s, d); bytes += fs.statSync(s).size; }
      files++;
    }
  }
  return { files, bytes };
}
function dirSize(p) { let n = 0; try { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); n += e.isDirectory() ? dirSize(f) : fs.statSync(f).size; } } catch (e) {} return n; }

class UserBackups {
  constructor(store, userData, log) { this.store = store; this.userData = userData; this.log = log || (() => {}); const last = this.list()[0]; this.lastHash = last && last.fp || ''; }
  get dir() { const d = (this.store.settings.backupDir) || path.join(this.userData, 'User Backups'); fs.mkdirSync(d, { recursive: true }); return d; }

  // A quick fingerprint of the content, so automatic backups only happen when something changed.
  fingerprint() {
    const st = this.store; let h = 0;
    const add = p => { try { const s = fs.statSync(p); h = (h * 31 + s.mtimeMs + s.size) % 1e15; } catch (e) {} };
    add(path.join(st.dataDir, 'library.json')); add(st.settingsFile);
    for (const sub of ['docs', 'playlists']) { try { for (const f of fs.readdirSync(path.join(st.dataDir, sub))) add(path.join(st.dataDir, sub, f)); } catch (e) {} }
    return String(h);
  }

  make(label) {
    const fp = this.fingerprint();
    if (label === 'auto' && fp === this.lastHash) return null;
    const name = 'Backup ' + stamp() + (label && label !== 'auto' ? ' (' + label + ')' : '');
    const dst = path.join(this.dir, name);
    const tmp = dst + '.partial';
    const st = this.store;
    fs.mkdirSync(path.join(tmp, 'Data'), { recursive: true });
    let files = 0;
    for (const ent of fs.readdirSync(st.dataDir, { withFileTypes: true })) {
      if (SKIP.has(ent.name)) continue;
      const s = path.join(st.dataDir, ent.name), d = path.join(tmp, 'Data', ent.name);
      if (ent.isDirectory()) files += copyTree(s, d, ent.name === 'media').files;
      else if (ent.isFile()) { fs.copyFileSync(s, d); files++; }
    }
    try { fs.copyFileSync(st.settingsFile, path.join(tmp, 'settings.json')); } catch (e) {}
    const lib = (() => { try { return JSON.parse(fs.readFileSync(path.join(st.dataDir, 'library.json'), 'utf8')); } catch (e) { return {}; } })();
    const count = sub => { try { return fs.readdirSync(path.join(st.dataDir, sub)).length; } catch (e) { return 0; } };
    fs.writeFileSync(path.join(tmp, 'backup.json'), JSON.stringify({ app: 'ClearStage', created: Date.now(), label: label || 'manual', fp, files, playlists: count('playlists'), items: count('docs'), workspaces: (lib.campuses || []).length }, null, 1));
    // Antivirus / indexing can hold a just-written folder for a moment: try a few times
    for (let i = 0; ; i++) { try { fs.renameSync(tmp, dst); break; } catch (e) { if (i >= 8 || e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES') throw e; const t = Date.now() + 250; while (Date.now() < t) {} } }
    this.lastHash = fp;
    this.prune();
    this.log('user backup made', dst);
    return name;
  }

  prune() {
    const autos = this.list().filter(b => b.label === 'auto');
    for (const b of autos.slice(KEEP)) { try { fs.rmSync(path.join(this.dir, b.name), { recursive: true, force: true }); } catch (e) {} }
    // tidy unfinished ones
    for (const n of fs.readdirSync(this.dir)) if (n.endsWith('.partial')) { try { fs.rmSync(path.join(this.dir, n), { recursive: true, force: true }); } catch (e) {} }
  }

  list() {
    let out = [];
    try {
      for (const n of fs.readdirSync(this.dir)) {
        if (!n.startsWith('Backup ') || n.endsWith('.partial')) continue;
        let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(this.dir, n, 'backup.json'), 'utf8')); } catch (e) { continue; }
        out.push(Object.assign({ name: n }, meta));
      }
    } catch (e) {}
    return out.sort((a, b) => (b.created || 0) - (a.created || 0));
  }
  size(name) { return dirSize(path.join(this.dir, path.basename(name), 'Data')); }
  remove(name) { fs.rmSync(path.join(this.dir, path.basename(name)), { recursive: true, force: true }); return true; }

  // Called at start-up (before anything is open): put the chosen backup back.
  static restoreNow(userData, backupFolder, log) {
    const src = backupFolder;
    if (!fs.existsSync(path.join(src, 'Data'))) throw new Error('Backup not found: ' + src);
    const aside = path.join(userData, 'Before restore ' + stamp());
    for (const n of ['Data', 'settings.json', 'session.json']) {
      const p = path.join(userData, n);
      if (fs.existsSync(p)) { fs.mkdirSync(aside, { recursive: true }); fs.renameSync(p, path.join(aside, n)); }
    }
    copyTree(path.join(src, 'Data'), path.join(userData, 'Data'), false);
    if (fs.existsSync(path.join(src, 'settings.json'))) {
      // keep using the same backup folder setting after restoring
      fs.copyFileSync(path.join(src, 'settings.json'), path.join(userData, 'settings.json'));
    }
    (log || (() => {}))('restored backup', src, 'previous data in', aside);
  }

  // ---- Share setup ----
  exportSetup(file, parts) {
    const st = this.store;
    const lib = JSON.parse(fs.readFileSync(path.join(st.dataDir, 'library.json'), 'utf8'));
    const s = st.settings;
    const out = { kind: 'betterpresenter-setup', version: 1, created: Date.now(), parts: [], library: {}, settings: {}, media: {} };
    const want = p => !parts || parts.includes(p);
    const media = new Set();
    if (want('themes')) { out.library.themes = lib.themes; ['defaultThemeId', 'songThemeId', 'scriptureThemeId'].forEach(k => out.library[k] = lib[k]); (lib.themes || []).forEach(t => t.background && t.background.media && media.add(t.background.media)); out.parts.push('themes'); }
    if (want('workspaces')) { out.library.campuses = lib.campuses; out.library.ccliLicence = lib.ccliLicence; (lib.campuses || []).forEach(c => c.logo && media.add(c.logo)); if (lib.logo) { out.library.logo = lib.logo; media.add(lib.logo); } out.parts.push('workspaces'); }
    if (want('plugins')) { out.library.plugins = lib.plugins; out.parts.push('plugins'); }
    if (want('folders')) { out.library.folders = (lib.folders || []).map(f => ({ id: f.id, name: f.name })); out.parts.push('folders'); }
    if (want('templates') && lib.templates) { out.library.templates = (lib.templates || []).filter(t => !t.withMedia); out.parts.push('templates'); }
    if (want('preferences')) {
      for (const k of ['transition', 'importDefaults', 'keymap', 'mask', 'reducedMotion', 'askOutputScreen', 'uiScale']) if (s[k] !== undefined) out.settings[k] = s[k];
      if (s.bible) out.settings.bible = { translation: s.bible.translation, versesPerSlide: s.bible.versesPerSlide, linesPerSlide: s.bible.linesPerSlide };
      out.parts.push('preferences');
    }
    for (const m of media) { try { out.media[m] = fs.readFileSync(path.join(st.dataDir, 'media', m)).toString('base64'); } catch (e) {} }
    fs.writeFileSync(file, JSON.stringify(out));
    return { parts: out.parts, bytes: fs.statSync(file).size };
  }
  readSetup(file) {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d.kind !== 'betterpresenter-setup') throw new Error('That isn’t a ClearStage setup file.');
    return d;
  }
  writeSetupMedia(media) {
    let n = 0;
    for (const name in media || {}) {
      const p = path.join(this.store.dataDir, 'media', path.basename(name));
      if (!fs.existsSync(p)) { fs.writeFileSync(p, Buffer.from(media[name], 'base64')); n++; }
    }
    return n;
  }
}
module.exports = { UserBackups };
