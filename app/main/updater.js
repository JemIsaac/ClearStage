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
    if (this.busy) return this.busy;
    this.busy = this._check().catch(e => { this.log('update check', e); return this.info = Object.assign({}, this.info, { error: e.message || String(e), checking: false }); })
      .finally(() => { this.busy = null; });
    return this.busy;
  }
  async _check() {
    if (!this.repo || !/^[\w.-]+\/[\w.-]+$/.test(this.repo)) return this.info = { available: false, current: this.current, reason: 'no-repo' };
    const res = await this.fetch(this.base() + '/latest/download/latest.json', { cache: 'no-store' });
    if (res.status === 404) return this.info = { available: false, current: this.current, checkedAt: Date.now() };   // no releases yet
    if (!res.ok) throw new Error('GitHub answered ' + res.status);
    const meta = await res.json();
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
    this.cleanOld(version);
    this.log('update ready', version);
    return this.info = info;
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
