// App updates from GitHub Releases.
//
// Every release on GitHub has two files:
//   latest.json             { "version": "0.19.0", "zip": "ClearStage-0.19.0.zip", "sha256": "…", "notes": "…" }
//   ClearStage-<version>.zip the same folder as a manual install ("Install ClearStage.bat" + app\)
//
// ClearStage reads https://github.com/<repo>/releases/latest/download/latest.json (no GitHub account
// or API limits needed), downloads a newer zip in the background, checks it, unpacks it into
// %LOCALAPPDATA%\ClearStage\updates, and then the normal installer runs from there - when you press
// Update now, or by itself when ClearStage closes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; } return false; };
const VERSION = /^\d+\.\d+\.\d+$/;

class Updater {
  constructor({ repo, current, dir, fetch, log }) {
    this.repo = repo; this.current = current; this.dir = dir; this.fetch = fetch; this.log = log || (() => {});
    this.info = { available: false, current };
    this.busy = null;
  }
  base() { return 'https://github.com/' + this.repo + '/releases'; }
  // Check GitHub, and download + unpack a newer version if there is one. Never throws.
  check() {
    // Already checking (maybe downloading an older version): check again straight after, so the answer is always the newest
    if (this.busy) { if (!this.again) this.again = this.busy.then(() => { this.again = null; return this.check(); }); return this.again; }
    this.busy = this._check().catch(e => { this.log('update check', e); return this.info = Object.assign({}, this.info, { error: e.message || String(e), checking: false }); })
      .finally(() => { this.busy = null; });
    return this.busy;
  }
  async _check() {
    if (!this.repo || !/^[\w.-]+\/[\w.-]+$/.test(this.repo)) return this.info = { available: false, current: this.current, reason: 'no-repo' };
    const meta = await this.latestMeta();
    if (!meta) return this.info = { available: false, current: this.current, checkedAt: Date.now() };   // no releases yet
    const version = String(meta.version || '').replace(/^v/i, '');
    if (!VERSION.test(version)) throw new Error('The latest release has no version number');
    const info = { available: newer(version, this.current), ready: false, version, current: this.current, notes: String(meta.notes || '').slice(0, 2000), checkedAt: Date.now(), page: this.base() + '/tag/v' + version };
    if (!info.available) return this.info = info;
    // Already downloaded this exact version: nothing more to fetch. (An older download waiting to install is
    // replaced by the newest one, so a PC several versions behind goes straight to the latest.)
    if (this.info.ready && this.info.version === version && this.info.source && fs.existsSync(path.join(this.info.source, 'app', 'setup', 'install.ps1'))) return this.info;
    this.info = Object.assign(info, { downloading: true });
    const zipName = path.basename(String(meta.zip || ('ClearStage-' + version + '.zip')));
    info.source = await this.download(version, zipName, meta.sha256);
    info.downloading = false; info.ready = true;
    // A newer release came out while this one downloaded: go straight on to that one
    try { const again = await this.latestMeta(); const v2 = again && String(again.version || '').replace(/^v/i, ''); if (v2 && VERSION.test(v2) && newer(v2, version)) { this.log('update: newer release appeared during download', v2); this.info = info; return this._check(); } } catch (e) {}
    this.cleanOld(version);
    this.log('update ready', version);
    return this.info = info;
  }
  // The newest latest.json. Asks twice (the "latest" link with caching off, and GitHub's list of releases) and keeps the higher version,
  // because the "latest" link can be cached for a while after a release.
  async latestMeta() {
    const got = [];
    try { const r = await this.fetch(this.base() + '/latest/download/latest.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) got.push(await r.json()); else if (r.status !== 404) throw new Error('GitHub answered ' + r.status); } catch (e) { this.log('update: latest link', e.message || e); }
    try {
      const r = await this.fetch('https://api.github.com/repos/' + this.repo + '/releases?per_page=5', { cache: 'no-store', headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ClearStage' } });
      if (r.ok) for (const rel of await r.json()) {
        if (rel.draft || rel.prerelease) continue;
        const asset = (rel.assets || []).find(a => a.name === 'latest.json'); if (!asset) continue;
        const v = String(rel.tag_name || '').replace(/^v/i, ''); if (got.some(m => String(m.version).replace(/^v/i, '') === v)) continue;
        if (got.length && !got.some(m => newer(v, String(m.version).replace(/^v/i, '')))) continue;
        const j = await this.fetch(this.base() + '/download/' + rel.tag_name + '/latest.json', { cache: 'no-store' }); if (j.ok) got.push(await j.json());
        break;
      }
    } catch (e) { this.log('update: release list', e.message || e); }
    if (!got.length) return null;
    return got.reduce((a, b) => newer(String(b.version).replace(/^v/i, ''), String(a.version).replace(/^v/i, '')) ? b : a);
  }
  async download(version, zipName, sha256) {
    fs.mkdirSync(this.dir, { recursive: true });
    const dest = path.join(this.dir, version);
    const found = findSource(dest);
    if (found && readVersion(found) === version) return found;
    const zip = path.join(this.dir, zipName), part = zip + '.part';
    const res = await this.fetch(this.base() + '/download/v' + version + '/' + encodeURIComponent(zipName));
    if (!res.ok) throw new Error('Couldn’t download version ' + version + ' (' + res.status + ')');
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha256 && crypto.createHash('sha256').update(buf).digest('hex') !== String(sha256).toLowerCase()) throw new Error('The download was damaged - it will be tried again later');
    fs.writeFileSync(part, buf); fs.rmSync(zip, { force: true }); fs.renameSync(part, zip);
    fs.rmSync(dest, { recursive: true, force: true }); fs.mkdirSync(dest, { recursive: true });
    await new Promise((ok, bad) => execFile('tar.exe', ['-xf', zip, '-C', dest], { windowsHide: true }, e => e ? bad(new Error('Couldn’t unpack the update: ' + e.message)) : ok()));
    fs.rmSync(zip, { force: true });
    const src = findSource(dest);
    if (!src || readVersion(src) !== version) throw new Error('The update file isn’t a ClearStage ' + version + ' release');
    return src;
  }
  cleanOld(keep) {
    try { for (const n of fs.readdirSync(this.dir)) if (n !== keep && !n.endsWith('.part')) fs.rmSync(path.join(this.dir, n), { recursive: true, force: true }); } catch (e) {}
  }
}

// The unpacked folder holding "app\setup\install.ps1" (the zip may or may not have a top folder)
function findSource(dir) {
  const ok = d => fs.existsSync(path.join(d, 'app', 'setup', 'install.ps1'));
  try {
    if (ok(dir)) return dir;
    for (const n of fs.readdirSync(dir)) { const d = path.join(dir, n); if (ok(d)) return d; }
  } catch (e) {}
  return null;
}
function readVersion(src) { try { return JSON.parse(fs.readFileSync(path.join(src, 'app', 'package.json'), 'utf8')).version; } catch (e) { return null; } }

module.exports = { Updater, newer };
