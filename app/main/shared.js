// Shared workspaces: a workspace can be shared through a folder every PC can reach (OneDrive,
// SharePoint or a network drive). Each PC keeps its own full copy and always plays from it,
// so a network drop never affects what's on screen.
//
// Folder layout (one folder per shared workspace):
//   (each folder is named after the workspace, e.g. "Main hall"; it's found by the id inside workspace.json,
//    and renamed automatically when the workspace is renamed)
//   <root>/<workspaceId>/workspace.json        the workspace itself (name, colour, logo, PIN)
//   <root>/<workspaceId>/docs/<id>.json        presentations and songs
//   <root>/<workspaceId>/playlists/<id>.json
//   <root>/<workspaceId>/folders/<id>.json     library folders
//   <root>/<workspaceId>/themes/<id>.json
//   <root>/<workspaceId>/media/<file>          pictures, videos, PowerPoints (content-named)
//   <root>/<workspaceId>/deleted.json          what was deleted, so it doesn't come back
//   <root>/<workspaceId>/pcs/<pcId>.json       which PCs use it and when they were last seen
//   <root>/<workspaceId>/access.json           who may edit or only view, invites sent, PCs removed
//
// Changes are found by comparing content (not file times, which OneDrive can change), against what
// was last synced. If both PCs changed the same item, the newer one wins and the other version goes
// into the recycle bin, so nothing is ever lost.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const ROOT_NAME = 'Shared workspaces';
// The shared Library: folders and items set to "every workspace" (including the Backgrounds folder) are
// kept the same on every PC that uses the shared folder. It lives next to the workspaces as "Library".
const LIB = '__library', LIB_DIR = 'Library';
const KINDS = ['docs', 'playlists', 'folders', 'themes'];
const ID_RE = /^[A-Za-z0-9_-]+\.json$/;                    // skips OneDrive conflict copies like "x-PCNAME.json"

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const hashOf = o => { if (!o) return ''; const c = Object.assign({}, o); delete c.modified; return crypto.createHash('sha1').update(JSON.stringify(c)).digest('hex'); };
function writeAtomic(f, text) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, f); }
const pinHash = (pin, salt) => crypto.createHash('sha256').update(salt + ':' + String(pin).trim()).digest('hex');

const MOVED = 'moved.json', ENDED = 'ended workspaces.json', TEAM = 'ClearStage team.json';
const isInside = (child, parent) => { const r = path.relative(parent, child); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
const countFiles = d => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? countFiles(path.join(d, e.name)) : /\.tmp$/.test(e.name) ? 0 : 1; } catch (e) {} return n; };

class Shared {
  constructor({ store, log, onApply, onStatus, onRemoved, version }) {
    this.onRemoved = onRemoved;
    this.store = store; this.log = log || (() => {}); this.onApply = onApply; this.onStatus = onStatus; this.version = version;
    this.status = { state: 'off', last: 0, message: '', spaces: {} };
    this.timer = null; this.running = false; this.again = false; this.watcher = null; this.ownWriteAt = 0; this.seenAt = {};
  }
  cfg() { return this.store.settings.shared || {}; }
  root() { return this.cfg().root || null; }
  joined() { return Object.keys(this.cfg().workspaces || {}); }
  libShared() { return !!this.root() && this.cfg().library !== false; }
  spaces() { return [...(this.libShared() ? [LIB] : []), ...this.joined()]; }
  pcId() { let c = this.cfg(); if (!c.pcId) { c = Object.assign({}, c, { pcId: crypto.randomBytes(6).toString('hex') }); this.store.saveSettings({ shared: c }); } return c.pcId; }
  pcName() { return this.cfg().pcName || require('os').hostname(); }
  stateFile() { return this.store.p('shared-state.json'); }

  // ---------- where the shared folder is ----------
  // Given any folder someone picks, work out the real root so folders never get nested.
  static resolveRoot(picked) {
    if (!picked) return null;
    const isSpace = d => fs.existsSync(path.join(d, 'workspace.json'));
    if (/shared workspaces$/i.test(path.basename(picked))) return picked;            // "Shared workspaces" or "ClearStage Shared workspaces"
    if (isSpace(picked)) return path.dirname(picked);                                      // picked a workspace folder
    try { if (fs.readdirSync(picked).some(n => isSpace(path.join(picked, n)))) return picked; } catch (e) {}
    const child = path.join(picked, ROOT_NAME);
    return child;
  }
  // The ClearStage folder the app was installed from (written by the installer).
  static installSource(execDir, appDir) {
    const f = path.join(execDir, 'install-source.txt');
    try { const p = fs.readFileSync(f, 'utf8').trim(); if (p && fs.existsSync(p)) return p; } catch (e) {}
    const dev = path.dirname(appDir); return fs.existsSync(path.join(dev, 'Install ClearStage.bat')) ? dev : null;
  }

  // ---------- folder names ----------
  // A workspace's folder is named after it ("Main hall"), so people can tell them apart in Explorer.
  static safeName(name, id) {
    const n = String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 60);
    return n && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? n : id;
  }
  // Find the folder holding a workspace (by the id inside it, whatever the folder is called).
  // A workspace added from an invite can live in its own folder (just that folder shared in OneDrive),
  // outside this PC's shared folder.
  ownDir(id) { const w = (this.cfg().workspaces || {})[id]; return (w && w.dir) || null; }
  ownDirs() { return Object.values(this.cfg().workspaces || {}).map(w => w && w.dir).filter(Boolean); }
  dirOf(id) {
    const own = this.ownDir(id);
    if (own && readJSON(path.join(own, 'workspace.json'), {}).id === id) return own;
    if (own) { const f = this.followWsMove(id, own); if (f) return f; }
    const root = this.root(); if (!root) return null;
    if (id === LIB) { const d = path.join(root, LIB_DIR); try { fs.mkdirSync(d, { recursive: true }); if (!fs.existsSync(path.join(d, 'library.json'))) writeAtomic(path.join(d, 'library.json'), JSON.stringify({ betterpresenterLibrary: 1, note: 'The shared ClearStage Library. Change it in ClearStage, not here.' })); } catch (e) { return null; } return d; }
    const cached = this._dirs && this._dirs[id];
    if (cached && readJSON(path.join(cached, 'workspace.json'), {}).id === id) return cached;
    this._dirs = {};
    const moved = [];
    try { for (const n of fs.readdirSync(root)) { const ws = readJSON(path.join(root, n, 'workspace.json'), null); if (ws && ws.id) this._dirs[ws.id] = path.join(root, n); else if (fs.existsSync(path.join(root, n, MOVED))) moved.push(path.join(root, n)); } } catch (e) {}
    if (!this._dirs[id] && this.joined().includes(id)) for (const d of moved) { const f = this.followWsMove(id, d); if (f) return f; }
    return this._dirs[id] || null;
  }
  // A workspace folder that was moved somewhere else leaves a note behind: follow it.
  followWsMove(id, oldDir) {
    const m = readJSON(path.join(oldDir, MOVED), null); if (!m || m.id !== id) return null;
    const to = [m.rel && path.resolve(oldDir, m.rel), m.movedTo].filter(Boolean).find(d => readJSON(path.join(d, 'workspace.json'), {}).id === id);
    if (!to) return null;
    const root = this.root(), inRoot = root && path.resolve(path.dirname(to)) === path.resolve(root);
    const c = this.cfg(), w = Object.assign({}, c.workspaces), cur = Object.assign({}, w[id]);
    if (inRoot) delete cur.dir; else cur.dir = to;
    w[id] = cur; this.store.saveSettings({ shared: Object.assign({}, c, { workspaces: w }) });
    this.log('workspace folder moved', oldDir, '->', to);
    return to;
  }
  // Move one shared workspace's folder: into `dest` (a folder you pick) or back into the shared folder (dest = null).
  async moveWs(id, dest) {
    const from = this.dirOf(id); if (!from) throw new Error('That workspace isn’t shared');
    if (!this.canManage(id)) throw new Error('Only people who can edit can move it');
    const root = this.root(), base = dest || root;
    if (!base) throw new Error('There’s no shared folder on this PC. Choose a folder instead.');
    if (path.resolve(path.dirname(from)) === path.resolve(base)) throw new Error('It’s already there');
    if (isInside(base, from)) throw new Error('Choose a folder outside the workspace’s own folder');
    const wsName = readJSON(path.join(from, 'workspace.json'), {}).name || 'Workspace';
    const prev = path.join(base, Shared.safeName(wsName, id));         // moving back to where it was: reuse that folder
    try { if (fs.readdirSync(prev).every(n => n === MOVED) && (readJSON(path.join(prev, MOVED), {}).id === id)) fs.rmSync(prev, { recursive: true, force: true }); } catch (e) {}
    const to = this.freeName(wsName, id, null, base);
    this.stop();
    try {
      await fsp.cp(from, to, { recursive: true, filter: s => path.basename(s) !== MOVED });
      if (countFiles(to) < countFiles(from)) throw new Error('Not everything copied, so it hasn’t moved');
    } catch (e) { try { fs.rmSync(to, { recursive: true, force: true }); } catch (x) {} this.start(); throw e; }
    // Empty the old folder, leaving only a note saying where it went (so other PCs follow it)
    this.ownWriteAt = Date.now();
    for (const n of fs.readdirSync(from)) try { fs.rmSync(path.join(from, n), { recursive: true, force: true }); } catch (e) {}
    writeAtomic(path.join(from, MOVED), JSON.stringify({ id, movedTo: to, rel: path.relative(from, to), at: Date.now(), by: this.pcName() }, null, 1));
    const c = this.cfg(), w = Object.assign({}, c.workspaces), cur = Object.assign({}, w[id]);
    if (dest && !(root && path.resolve(dest) === path.resolve(root))) cur.dir = to; else delete cur.dir;
    w[id] = cur; this.store.saveSettings({ shared: Object.assign({}, c, { workspaces: w }) });
    this._dirs = {};
    this.start();
    return { from, to };
  }
  freeName(name, id, except, inDir) {
    const root = inDir || this.root(), base = Shared.safeName(name, id);
    for (let i = 1; i < 100; i++) {
      const n = i === 1 ? base : base + ' (' + i + ')', full = path.join(root, n);
      if (full === except || !fs.existsSync(full)) return full;
    }
    return path.join(root, id);
  }
  // Keep the folder name in step with the workspace name (best effort: skipped if a file is in use).
  renameDir(id, name) {
    const cur = this.dirOf(id); if (!cur || cur === this.ownDir(id)) return cur;   // never rename a folder someone else shared
    if (path.basename(cur) === Shared.safeName(name, id)) return cur;
    const want = this.freeName(name, id, cur);
    if (want === cur) return cur;
    try { this.ownWriteAt = Date.now(); fs.renameSync(cur, want); this._dirs[id] = want; return want; } catch (e) { return cur; }
  }

  // ---------- what's available / sharing / joining ----------
  available() {
    const root = this.root(), out = [];
    const dirs = [];
    if (root && fs.existsSync(root)) for (const n of fs.readdirSync(root)) dirs.push(path.join(root, n));
    for (const d of this.ownDirs()) if (!dirs.some(x => path.resolve(x) === path.resolve(d))) dirs.push(d);
    for (const full of dirs) {
      const ws = readJSON(path.join(full, 'workspace.json'), null);
      if (!ws || !ws.id) continue;
      const pcs = [];
      try { for (const f of fs.readdirSync(path.join(full, 'pcs'))) { const p = readJSON(path.join(full, 'pcs', f), null); if (p) pcs.push({ id: f.replace(/\.json$/, ''), name: p.name, seen: p.seen, version: p.version }); } } catch (e) {}
      out.push({ id: ws.id, name: ws.name, color: ws.color, sharedBy: ws.sharedBy, created: ws.created, hasPin: !!ws.pinHash, joined: this.joined().includes(ws.id), pcs: pcs.filter(p => p.id !== this.pcId()).sort((a, b) => b.seen - a.seen) });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  // ---- Team folder ----
  // A shared folder can be a team folder: every PC that uses it gets every workspace shared in it,
  // with no invites. Good for one school or church team that shares one OneDrive/SharePoint folder.
  team(root = this.root()) { const t = root ? readJSON(path.join(root, TEAM), null) : null; return t && t.team ? t : null; }
  setTeam(on, name) {
    const root = this.root(); if (!root) throw new Error('Set up sharing first');
    const f = path.join(root, TEAM);
    if (on) writeAtomic(f, JSON.stringify({ team: true, name: String(name || '').trim().slice(0, 60) || 'Team', by: this.pcName(), at: Date.now() }, null, 1));
    else try { fs.unlinkSync(f); } catch (e) {}
    this.kick(300);
  }
  autoAdd() {
    if (!this.team() || this.cfg().autoAdd === false) return 0;
    const hidden = this.cfg().hidden || [];
    let n = 0;
    for (const a of this.available()) {
      if (a.joined || hidden.includes(a.id) || this.roleOf(a.id) === 'removed') continue;
      const ws = readJSON(path.join(this.dirOf(a.id), 'workspace.json'), {});
      if (ws.pinHash) continue;                                   // PIN-protected ones still need the PIN
      this.markJoined(a.id); n++; this.log('team: added', a.name);
    }
    return n;
  }

  // ---- Who has access ----
  // ClearStage keeps this list in the shared folder and every PC follows it: removed PCs stop syncing,
  // view-only PCs receive changes but never send them. (Who can open the folder itself is up to OneDrive.)
  accessOf(id, dir) { const d = dir || this.dirOf(id); const a = d ? readJSON(path.join(d, 'access.json'), {}) : {}; return { people: a.people || {}, invites: a.invites || [], removed: a.removed || {} }; }
  saveAccess(id, a, dir) { const d = dir || this.dirOf(id); if (!d) throw new Error('That shared workspace can’t be found'); this.ownWriteAt = Date.now(); writeAtomic(path.join(d, 'access.json'), JSON.stringify(a, null, 1)); }
  roleOf(id, pc = this.pcId()) {
    if (id === LIB) return 'edit';
    const d = this.dirOf(id); if (!d) return 'edit';
    const a = this.accessOf(id), ws = readJSON(path.join(d, 'workspace.json'), {});
    if (a.removed[pc]) return 'removed';
    if (ws.ownerPc === pc) return 'owner';
    if (!ws.ownerPc && pc === this.pcId() && ws.sharedBy && ws.sharedBy === this.pcName()) return 'owner';   // shared before owners were recorded
    return (a.people[pc] && a.people[pc].role) || 'edit';
  }
  canManage(id) { const r = this.roleOf(id); return r === 'owner' || r === 'edit'; }
  accessList(id) {
    const d = this.dirOf(id); if (!d) return null;
    const a = this.accessOf(id), ws = readJSON(path.join(d, 'workspace.json'), {}), me = this.pcId();
    const pcs = [];
    try { for (const f of fs.readdirSync(path.join(d, 'pcs'))) { const pc = f.replace(/\.json$/, ''), p = readJSON(path.join(d, 'pcs', f), null); if (!p || a.removed[pc]) continue; pcs.push({ id: pc, name: p.name, seen: p.seen, email: (a.people[pc] || {}).email || '', role: this.roleOf(id, pc), me: pc === me }); } } catch (e) {}
    if (!pcs.some(p => p.me)) pcs.push({ id: me, name: this.pcName(), seen: Date.now(), role: this.roleOf(id), me: true });
    const rank = { owner: 0, edit: 1, view: 2 };
    pcs.sort((x, y) => (rank[x.role] - rank[y.role]) || String(x.name).localeCompare(y.name));
    return { id, name: ws.name, myRole: this.roleOf(id), canManage: this.canManage(id), hasOwner: !!ws.ownerPc, pcs, invites: a.invites.slice().sort((x, y) => y.at - x.at) };
  }
  setRole(id, pc, role) {
    if (!this.canManage(id)) throw new Error('Only people who can edit can change access');
    if (this.roleOf(id, pc) === 'owner') throw new Error('The PC that shared it always keeps access');
    const a = this.accessOf(id); a.people[pc] = Object.assign({}, a.people[pc], { role: role === 'view' ? 'view' : 'edit' }); this.saveAccess(id, a); this.kick(300);
  }
  removePc(id, pc) {
    if (!this.canManage(id)) throw new Error('Only people who can edit can remove someone');
    if (pc === this.pcId()) throw new Error('To remove this PC, choose Stop sharing on this PC');
    if (this.roleOf(id, pc) === 'owner') throw new Error('The PC that shared it can’t be removed');
    const a = this.accessOf(id); a.removed[pc] = Date.now(); delete a.people[pc]; this.saveAccess(id, a);
    try { fs.unlinkSync(path.join(this.dirOf(id), 'pcs', pc + '.json')); } catch (e) {}
    this.kick(300);
  }
  // Hand the workspace to another PC (only the owner can), or claim it when no owner was ever recorded.
  setOwner(id, pc) {
    const d = this.dirOf(id); if (!d) throw new Error('That shared workspace can’t be found');
    const f = path.join(d, 'workspace.json'), ws = readJSON(f, null); if (!ws) throw new Error('That shared workspace can’t be read right now');
    const me = this.pcId();
    if (ws.ownerPc ? ws.ownerPc !== me : !this.canManage(id)) throw new Error('Only the owner can hand it to another PC');
    const a = this.accessOf(id); if (a.removed[pc]) throw new Error('That PC was removed. Invite it again first.');
    ws.ownerPc = pc; this.ownWriteAt = Date.now(); writeAtomic(f, JSON.stringify(ws, null, 1));
    if (a.people[pc]) { a.people[pc].role = 'edit'; this.saveAccess(id, a); }
    this.kick(300);
  }
  addInvite(id, email, role) {
    if (!this.canManage(id)) throw new Error('Only people who can edit can invite someone');
    const a = this.accessOf(id), inv = { id: crypto.randomBytes(6).toString('hex'), email: String(email || '').trim(), role: role === 'view' ? 'view' : 'edit', at: Date.now(), by: this.pcName() };
    a.invites.push(inv); this.saveAccess(id, a); return inv;
  }
  decline(id, inviteId, dir) {
    const a = this.accessOf(id, dir), i = a.invites.find(x => x.id === inviteId);
    if (i) { i.declined = Date.now(); this.saveAccess(id, a, dir); }
  }
  cancelInvite(id, inviteId) {
    if (!this.canManage(id)) throw new Error('Only people who can edit can cancel an invite');
    const a = this.accessOf(id); a.invites = a.invites.filter(i => i.id !== inviteId); this.saveAccess(id, a);
  }

  // `base`: put it in a folder of your choosing instead of the shared folder
  share(campus, pin, base) {
    const root = this.root(); if (!root && !base) throw new Error('Choose the shared folder first.');
    if (this.dirOf(campus.id)) throw new Error('This workspace is already shared.');
    const dir = this.freeName(campus.name, campus.id, null, base || null);
    fs.mkdirSync(dir, { recursive: true });
    const salt = crypto.randomBytes(8).toString('hex');
    const ws = Object.assign({}, campus, { sharedBy: this.pcName(), ownerPc: this.pcId(), created: Date.now() }, pin ? { pinSalt: salt, pinHash: pinHash(pin, salt) } : {});
    writeAtomic(path.join(dir, 'workspace.json'), JSON.stringify(ws, null, 1));
    if (root) try { const f = path.join(root, ENDED), e = readJSON(f, null); if (e && e[campus.id]) { delete e[campus.id]; writeAtomic(f, JSON.stringify(e, null, 1)); } } catch (x) {}
    this.markJoined(campus.id, base && !(root && path.resolve(base) === path.resolve(root)) ? dir : undefined);
    this.pin(dir);
    this.kick(200);
    return { ok: true };
  }
  join(id, pin, inviteId, ownDir) {
    if (ownDir && this.root() && path.resolve(path.dirname(ownDir)).toLowerCase() === path.resolve(this.root()).toLowerCase()) ownDir = null;   // it's in this PC's shared folder anyway
    const dir = ownDir || this.dirOf(id);
    const ws = dir && readJSON(path.join(dir, 'workspace.json'), null);
    if (!ws) throw new Error('That shared workspace can’t be found any more.');
    const a = this.accessOf(id, dir), me = this.pcId();
    const inv = inviteId && a.invites.find(i => i.id === inviteId);
    if (inviteId && !inv) throw new Error('This invite was cancelled. Ask for a new one.');
    if (!inv && a.removed[me]) throw new Error('This PC was removed from “' + ws.name + '”. Ask for a new invite.');
    if (!inv && ws.pinHash && pinHash(pin || '', ws.pinSalt) !== ws.pinHash) throw new Error('That PIN isn’t right.');
    this.markJoined(id, ownDir);
    if (inv) { delete a.removed[me]; a.people[me] = { role: inv.role === 'view' ? 'view' : 'edit', name: this.pcName(), email: inv.email || '' }; try { this.saveAccess(id, a); } catch (e) { this.log('access', e); } }
    this.pin(dir);
    this.kick(100);
    return { ok: true, workspace: this.campusOf(ws) };
  }
  leave(id) {
    const c = this.cfg(), w = Object.assign({}, c.workspaces); delete w[id];
    const hidden = this.team() ? [...new Set([...(c.hidden || []), id])] : c.hidden;   // a team folder would add it straight back
    this.store.saveSettings({ shared: Object.assign({}, c, { workspaces: w }, hidden ? { hidden } : {}) });
    const st = readJSON(this.stateFile(), {}); delete st[id]; writeAtomic(this.stateFile(), JSON.stringify(st));
    const d = this.dirOf(id); if (d) { try { fs.unlinkSync(path.join(d, 'pcs', this.pcId() + '.json')); } catch (e) {} try { const a = this.accessOf(id, d); if (a.people[this.pcId()]) { delete a.people[this.pcId()]; this.saveAccess(id, a, d); } } catch (e) {} }
    this.publishStatus();
  }
  // Stop sharing everywhere: removes the shared copy (each PC keeps its own copy as a local workspace).
  // mode 'delete': other PCs delete it too; 'stop': they keep their own copy
  unshare(id, mode) {
    const d0 = this.dirOf(id), ws0 = d0 ? readJSON(path.join(d0, 'workspace.json'), {}) : {};
    if (ws0.ownerPc && ws0.ownerPc !== this.pcId()) throw new Error('Only the PC that shared it can remove it for everyone');
    this.leave(id);
    const dir = this.dirOf(id);
    const root = this.root();
    if (root && dir && path.dirname(dir) === root) { try { const f = path.join(root, ENDED), e = readJSON(f, {}); e[id] = { mode: mode === 'delete' ? 'delete' : 'stop', at: Date.now(), by: this.pcName() }; writeAtomic(f, JSON.stringify(e, null, 1)); } catch (x) {} }
    if (dir && fs.existsSync(path.join(dir, 'workspace.json'))) fs.rmSync(dir, { recursive: true, force: true });
  }
  markJoined(id, dir) { const c = this.cfg(); this.store.saveSettings({ shared: Object.assign({}, c, { hidden: (c.hidden || []).filter(x => x !== id) }, { workspaces: Object.assign({}, c.workspaces, { [id]: Object.assign({ at: Date.now() }, dir ? { dir } : {}) }) }) }); }
  campusOf(ws) { const c = Object.assign({}, ws); for (const k of ['sharedBy', 'ownerPc', 'created', 'pinSalt', 'pinHash']) delete c[k]; return c; }
  // Ask OneDrive to keep the shared files on this PC (so videos are never "cloud only" at showtime).
  // OneDrive / SharePoint: "Always keep on this device" for the folder itself (so anything added later is
  // downloaded straight away too) and everything already in it. Never left as online-only placeholders.
  pin(dir) { if (process.platform !== 'win32' || !dir) return; try { const cp = require('child_process'); cp.spawn('attrib.exe', ['+P', '-U', dir], { windowsHide: true, detached: true, stdio: 'ignore' }).unref(); cp.spawn('attrib.exe', ['+P', '-U', dir + '\\*', '/S', '/D'], { windowsHide: true, detached: true, stdio: 'ignore' }).unref(); } catch (e) {} }

  pinAll() { for (const d of new Set([this.root(), ...this.ownDirs()].filter(Boolean))) if (fs.existsSync(d)) this.pin(d); }

  // ---------- scheduling ----------
  start() {
    clearInterval(this.timer); this.stopWatch();
    if (!this.active()) { this.status.state = 'off'; this.publishStatus(); return; }
    this.timer = setInterval(() => this.kick(0), 10000);
    this.pinAll(); clearInterval(this.pinTimer); this.pinTimer = setInterval(() => this.pinAll(), 60 * 60 * 1000);
    this.watchers = [];
    for (const d of [this.root(), ...this.ownDirs()].filter(Boolean)) {
      try {
        const w = fs.watch(d, { recursive: true }, (ev, name) => {
          if (!name || /\.tmp$|[\\/]?pcs[\\/]/.test(name)) return;
          if (Date.now() - this.ownWriteAt < 2500) return;                  // our own writes
          this.kick(600);
        });
        w.on('error', () => { try { w.close(); } catch (e) {} });
        this.watchers.push(w);
      } catch (e) {}
    }
    this.kick(500);
  }
  active() { return (this.spaces().length > 0 || (!!this.root() && !!this.team())) && (!!this.root() || this.ownDirs().length > 0); }
  stopWatch() { for (const w of this.watchers || []) { try { w.close(); } catch (e) {} } this.watchers = []; }
  stop() { clearInterval(this.timer); clearInterval(this.pinTimer); this.stopWatch(); clearTimeout(this.kickT); }
  kick(delay) {
    if (!this.active()) return;
    clearTimeout(this.kickT);
    this.kickT = setTimeout(() => this.run(), delay === undefined ? 700 : delay);
  }
  // Another PC moved the shared folder: it leaves moved.json behind, so follow it here too.
  followMove() {
    const root = this.root(); if (!root) return false;
    let m; try { m = JSON.parse(fs.readFileSync(path.join(root, MOVED), 'utf8')); } catch (e) { return false; }
    const to = [m.rel && path.resolve(root, m.rel), m.movedTo].filter(Boolean).find(d => path.resolve(d) !== path.resolve(root) && fs.existsSync(d));
    if (!to) throw new Error('The shared folder was moved to ' + m.movedTo + '. Choose it again in Settings → Shared workspaces.');
    this.store.saveSettings({ shared: Object.assign({}, this.cfg(), { root: to }) });
    this.log('shared folder moved', root, '->', to);
    return true;
  }
  // Copy the whole shared folder into `dest` and point every PC at the new place.
  async moveTo(dest) {
    const root = this.root(); if (!root || !fs.existsSync(root)) throw new Error('Can’t reach the shared folder');
    const to = path.join(dest, path.basename(root));
    if (path.resolve(to) === path.resolve(root)) throw new Error('The shared folder is already there');
    if (isInside(to, root)) throw new Error('Choose a folder outside the shared folder');
    if (fs.existsSync(to) && fs.readdirSync(to).length) throw new Error('There’s already a folder called “' + path.basename(to) + '” there');
    this.stop();
    try {
      await fs.promises.cp(root, to, { recursive: true, filter: s => path.basename(s) !== MOVED });
      if (countFiles(to) < countFiles(root) - 1) throw new Error('Not everything copied. The shared folder hasn’t moved.');
    } catch (e) { try { fs.rmSync(to, { recursive: true, force: true }); } catch (x) {} this.start(); throw e; }
    fs.writeFileSync(path.join(root, MOVED), JSON.stringify({ movedTo: to, rel: path.relative(root, to), at: Date.now(), by: this.pcName() }, null, 1));
    this.store.saveSettings({ shared: Object.assign({}, this.cfg(), { root: to }) });
    this.start();
    return { from: root, to };
  }
  async run() {
    if (this.running) { this.again = true; return this.status; }
    try { if (this.followMove()) { this.start(); return this.status; } }
    catch (e) { this.status = Object.assign(this.status, { state: 'error', message: e.message }); this.publishStatus(); return this.status; }
    this.running = true;
    try {
      if (this.root() && !fs.existsSync(this.root())) throw new Error('Can’t reach the shared folder: ' + this.root());
      const t0 = Date.now(); this.status.state = 'syncing'; this.status.since = t0; this.publishStatus(true);
      let sent = 0, got = 0;
      try { this.autoAdd(); } catch (e) { this.log('team', e); }
      const list = this.spaces();
      for (let i = 0; i < list.length; i++) {
        const id = list[i];
        this.status.progress = { done: i, total: list.length, name: id === LIB ? 'Library' : (readJSON(path.join(this.dirOf(id) || '', 'workspace.json'), {}).name || 'Workspace'), sent, got };
        this.publishStatus(true);
        const r = await this.syncSpace(id); sent += r.sent; got += r.got;
      }
      this.status.lastResult = { sent, got, at: Date.now() };
      delete this.status.progress;
      const lost = Object.keys(this.unreachable || {}).filter(id => this.joined().includes(id));
      this.status = Object.assign(this.status, { state: lost.length ? 'error' : 'ok', last: Date.now(), message: lost.length ? 'Can’t find the folder for ' + lost.length + ' shared workspace' + (lost.length === 1 ? '' : 's') + '. It may still be downloading, or its OneDrive shortcut was removed.' : sent || got ? `Sent ${sent}, received ${got}` : 'Up to date' });
    } catch (e) {
      delete this.status.progress;
      this.status = Object.assign(this.status, { state: 'error', message: e.message });
      this.log('shared', e);
    } finally {
      this.running = false;
      this.publishStatus();
      if (this.again) { this.again = false; this.kick(500); }
    }
    return this.status;
  }
  publishStatus(light) {
    if (light && this.status.spaces) { if (this.onStatus) this.onStatus(this.status); return; }   // progress ticks: skip re-reading the folders
    const spaces = {};
    try { for (const a of this.available()) if (a.joined) spaces[a.id] = { name: a.name, pcs: a.pcs, role: this.roleOf(a.id) }; } catch (e) {}
    this.status.spaces = spaces; this.status.pcName = this.pcName(); this.status.root = this.root();
    try { const t = this.team(); this.status.team = t ? t.name : null; } catch (e) {}
    if (this.onStatus) this.onStatus(this.status);
  }

  // ---------- the actual sync for one workspace ----------
  // Only things that clearly belong to this workspace are shared. Content from local workspaces, and
  // items set to "every workspace on this PC", never leave the PC.
  localItems(wsId, all) {
    const { library, docs, playlists } = all;
    const items = {};
    if (wsId === LIB) {
      const every = w => !Array.isArray(w) || !w.length;
      const folders = (library.folders || []).filter(f => every(f.workspaces));
      for (const f of folders) items['folders/' + f.id] = f;
      const ids = new Set(folders.map(f => f.id)), wsFolder = new Set((library.folders || []).filter(f => !every(f.workspaces)).map(f => f.id));
      for (const d of Object.values(docs)) if (d.scope === 'library' && every(d.workspaces) && (d.folderId ? ids.has(d.folderId) : true) && !wsFolder.has(d.folderId)) items['docs/' + d.id] = d;
      const used = JSON.stringify(Object.values(items));
      for (const t of library.themes || []) if (used.includes('"' + t.id + '"')) items['themes/' + t.id] = t;
      return items;
    }
    const mine = w => Array.isArray(w) && w.includes(wsId);
    const cs = library.campuses || [];
    const pls = Object.values(playlists).filter(p => p.campus === wsId);
    for (const p of pls) items['playlists/' + p.id] = p;
    const referenced = new Set(); for (const p of pls) for (const e of p.entries || []) if (e.docId) referenced.add(e.docId);
    const folders = (library.folders || []).filter(f => mine(f.workspaces));
    for (const f of folders) items['folders/' + f.id] = f;
    const folderIds = new Set(folders.map(f => f.id));
    for (const d of Object.values(docs)) {
      const take = referenced.has(d.id) || (d.scope === 'library' && (mine(d.workspaces) || ((d.workspaces === undefined || d.workspaces === null) && d.folderId && folderIds.has(d.folderId))));
      if (take) items['docs/' + d.id] = d;
    }
    const used = JSON.stringify(Object.values(items));
    for (const t of library.themes || []) if (used.includes('"' + t.id + '"')) items['themes/' + t.id] = t;
    const campus = cs.find(c => c.id === wsId); if (campus) items['workspace'] = campus;
    return items;
  }
  remoteItems(dir) {
    const items = {};
    for (const k of KINDS) {
      let names = []; try { names = fs.readdirSync(path.join(dir, k)); } catch (e) {}
      for (const n of names) { if (!ID_RE.test(n)) continue; const o = readJSON(path.join(dir, k, n), undefined); if (o === undefined) { items[k + '/' + n.slice(0, -5)] = { __unreadable: true }; continue; } if (o && o.id && o.id !== n.slice(0, -5)) continue;   // a OneDrive conflict copy ("id-PCNAME.json"): never treat it as a real item
        items[k + '/' + n.slice(0, -5)] = o; }
    }
    const ws = readJSON(path.join(dir, 'workspace.json'), null); if (ws) items['workspace'] = ws;
    return items;
  }
  remoteFile(dir, key) { return key === 'workspace' ? path.join(dir, 'workspace.json') : path.join(dir, key + '.json'); }

  async syncSpace(wsId) {
    const dir = this.dirOf(wsId);
    if (!dir) {
      // Only act when the PC that shared it left a note saying it ended it. A folder that's just missing
      // (OneDrive busy, a drive not connected, a shortcut removed) never deletes anything here.
      const ended = wsId !== LIB && this.root() ? readJSON(path.join(this.root(), ENDED), {})[wsId] : null;
      if (ended && (ended.mode === 'delete' || ended.mode === 'stop') && this.joined().includes(wsId)) {
        this.leave(wsId); this.log('shared workspace ended by its owner', wsId, ended.mode);
        if (this.onRemoved) this.onRemoved({ id: wsId, deleted: ended.mode === 'delete', stopped: ended.mode === 'stop' });
      } else if (wsId !== LIB) this.unreachable = Object.assign(this.unreachable || {}, { [wsId]: Date.now() });
      return { sent: 0, got: 0 };
    }
    if (this.unreachable) delete this.unreachable[wsId];
    const role = this.roleOf(wsId), canEdit = role !== 'view';
    if (role === 'removed') {               // removed by someone who manages it: keep this PC's copy, stop syncing
      const name = readJSON(path.join(dir, 'workspace.json'), {}).name;
      this.leave(wsId); this.log('removed from shared workspace', wsId);
      if (this.onRemoved) this.onRemoved({ id: wsId, name });
      return { sent: 0, got: 0 };
    }
    const all = this.store.loadAll();
    const L = this.localItems(wsId, all), R = this.remoteItems(dir);
    const stAll = readJSON(this.stateFile(), {}), st = stAll[wsId] || { items: {} };
    const tombL = readJSON(this.store.p('deleted.json'), {});
    const tombR = readJSON(path.join(dir, 'deleted.json'), {});
    const patch = { docs: [], playlists: [], folders: [], themes: [], campuses: [], removeDocs: [], removePlaylists: [], removeFolders: [] };
    let sent = 0, got = 0, tombChanged = false;
    const keys = new Set([...Object.keys(L), ...Object.keys(R), ...Object.keys(st.items)]);
    const localTomb = key => { const [k, id] = key.split('/'); return tombL[k + '/' + id + '.json'] || (k === 'folders' || k === 'themes' ? tombL[key] : 0); };

    for (const key of keys) {
      if (R[key] && R[key].__unreadable) continue;                       // half-downloaded: try again next time
      const kind = key === 'workspace' ? 'workspace' : key.split('/')[0];
      let lo = L[key], ro = R[key];
      // Already on this PC but not counted for this workspace (e.g. an item used by another workspace's playlist): compare with it, don't copy it again every round
      if (!lo && ro && (kind === 'docs' || kind === 'playlists')) { const own = (kind === 'docs' ? all.docs : all.playlists)[key.split('/')[1]]; if (own) lo = own; }
      if (kind === 'workspace' && ro) ro = this.campusOf(ro);
      const lh = hashOf(lo), rh = hashOf(ro), last = st.items[key] || {};
      if (lh === rh) { if (lh) st.items[key] = { l: lh, r: rh }; else delete st.items[key]; continue; }
      const lChanged = lh !== (last.l || ''), rChanged = rh !== (last.r || '');
      // Deleted on this PC? (A deletion always wins: it's only undone by restoring from the Recycle bin,
      // which clears the mark. Edits another PC made to a deleted playlist go to the bin there, not back here.)
      // ...unless someone restored it from their Recycle bin after it was deleted here: then it comes back everywhere
      if (!lo && localTomb(key) && ro && (ro.restoredAt || 0) > localTomb(key)) { this.store.untombstone(key.split('/')[0] + '/' + key.split('/')[1] + '.json'); this.applyLocal(kind, ro, patch); got++; st.items[key] = { l: rh, r: rh }; continue; }
      if (!lo && localTomb(key) && kind !== 'workspace' && (last.l || kind === 'playlists' || (ro && (ro.modified || 0) <= localTomb(key)))) {
        if (!canEdit) { if (ro) { this.applyLocal(kind, ro, patch); got++; st.items[key] = { l: rh, r: rh }; } else delete st.items[key]; continue; }   // view only: put it back
        // Remove it from the shared folder too, unless another PC changed it after it was deleted here
        if (ro && (kind === 'playlists' || !rChanged || (ro.modified || 0) <= localTomb(key))) { this.log('sync: deleted here, removing from the shared folder', wsId, key, ro.name); this.ownWriteAt = Date.now(); try { fs.unlinkSync(this.remoteFile(dir, key)); } catch (e) {} tombR[key] = Date.now(); tombChanged = true; sent++; }
        delete st.items[key]; continue;
      }
      // Deleted on another PC?
      const restoredHere = lo && kind === 'playlists' && (lo.restoredAt || 0) > (tombR[key] || 0);   // restored after it was deleted elsewhere: send it back
      if (!ro && tombR[key] && kind !== 'workspace' && !restoredHere && (last.r || kind === 'playlists')) {
        if (lo && (!lChanged || kind === 'playlists')) { this.log('sync: removed here (deleted on another PC)', wsId, key, lo.name); this.removeLocal(kind, lo, patch); got++; }
        delete st.items[key]; continue;
      }
      let push;
      if (lo && !ro) push = true;
      else if (ro && !lo) push = false;
      else if (lChanged && !rChanged) push = true;
      else if (rChanged && !lChanged) {
        // OneDrive / SharePoint sometimes put back an older copy of a file. Never let an older copy replace newer work here.
        const older = lo && (kind === 'playlists' || kind === 'docs') && (ro.modified || 0) < (lo.modified || 0);
        if (older) this.log('sync: shared copy is older than this PC’s, keeping mine', wsId, key, lo.name, 'theirs', ro.modified, 'mine', lo.modified);
        push = !!older;
      }
      else {                                                               // both changed: newer wins, the other goes to the bin
        push = (lo.modified || 0) >= (ro.modified || 0);
        this.log('sync: both PCs changed', wsId, key, push ? 'keeping mine' : 'keeping theirs');
        const loser = push ? ro : lo;
        if (kind === 'docs' || kind === 'playlists') this.store.binPut(kind === 'docs' ? 'item' : 'playlist', loser, (loser.name || 'Item') + ' (the other version)');
      }
      if (push && !canEdit) { if (!ro) continue; push = false; }        // view only: never send, take theirs
      if (push && lo) {
        this.ownWriteAt = Date.now();
        if (kind === 'workspace') { const cur = readJSON(path.join(dir, 'workspace.json'), {}); writeAtomic(path.join(dir, 'workspace.json'), JSON.stringify(Object.assign({}, cur, lo), null, 1)); }
        else writeAtomic(this.remoteFile(dir, key), JSON.stringify(lo));
        if (tombR[key]) { delete tombR[key]; tombChanged = true; }
        sent++;
      } else if (!push && ro) {
        if (kind === 'playlists' || kind === 'docs') this.log('sync: took the other PC’s copy', wsId, key, ro.name, 'theirs', ro.modified, 'mine', lo && lo.modified, lChanged ? 'both changed' : '', (ro.entries || []).length, lo && (lo.entries || []).length);
        this.applyLocal(kind, ro, patch); got++;
      }
      st.items[key] = { l: rh || lh, r: rh || lh };
      if (push) st.items[key] = { l: lh, r: lh };
    }

    // Library records (folders, themes, the workspace) are merged into library.json in one go.
    if (patch.folders.length || patch.themes.length || patch.campuses.length || patch.removeFolders.length) {
      const libFile = this.store.p('library.json'), lib = readJSON(libFile, all.library);
      const upsert = (arr, o) => { const i = arr.findIndex(x => x.id === o.id); if (i >= 0) arr[i] = Object.assign({}, arr[i], o); else arr.push(o); };
      lib.folders = lib.folders || []; lib.themes = lib.themes || []; lib.campuses = lib.campuses || [];
      patch.folders.forEach(f => upsert(lib.folders, f)); patch.themes.forEach(t => upsert(lib.themes, t)); patch.campuses.forEach(c => upsert(lib.campuses, c));
      lib.folders = lib.folders.filter(f => !patch.removeFolders.includes(f.id));
      this.store.saveLibrary(lib);
    }
    // Media: anything referenced on one side and missing on the other.
    const mediaDir = this.store.p('media'), rMedia = path.join(dir, 'media');
    fs.mkdirSync(rMedia, { recursive: true });
    const haveL = new Set(fs.readdirSync(mediaDir)), haveR = new Set(fs.readdirSync(rMedia));
    const refs = objs => { const out = new Set(); const s = JSON.stringify(objs); for (const m of s.matchAll(/"([A-Za-z0-9_-]+\.[A-Za-z0-9]{2,5})"/g)) out.add(m[1]); return out; };
    const wsName = wsId === LIB ? 'Library' : (readJSON(path.join(dir, 'workspace.json'), {}).name || 'Workspace');
    const up = canEdit ? [...refs(Object.values(L))].filter(f => haveL.has(f) && !haveR.has(f)) : [];
    const down = [...refs(Object.values(R))].filter(f => haveR.has(f) && !haveL.has(f));
    // Copying pictures and videos happens in the background, so a big video never holds up
    // playlists and slides syncing.
    this.queueMedia('up', wsId, wsName, up.map(f => [path.join(mediaDir, f), path.join(rMedia, f)]));
    this.queueMedia('down', wsId, wsName, down.map(f => [path.join(rMedia, f), path.join(mediaDir, f)]));
    const newMedia = false;

    if (tombChanged) { this.ownWriteAt = Date.now(); writeAtomic(path.join(dir, 'deleted.json'), JSON.stringify(tombR)); }
    stAll[wsId] = st; writeAtomic(this.stateFile(), JSON.stringify(stAll));
    // Say hello (at most once a minute, so the folder isn't constantly changing)
    if (!this.seenAt[wsId] || Date.now() - this.seenAt[wsId] > 60000) { try { this.seenAt[wsId] = Date.now(); this.ownWriteAt = Date.now(); writeAtomic(path.join(dir, 'pcs', this.pcId() + '.json'), JSON.stringify({ name: this.pcName(), seen: Date.now(), version: this.version })); } catch (e) {} }
    // Name the folder after the workspace (uses the agreed name, after this sync)
    if (wsId !== LIB && canEdit) this.renameDir(wsId, readJSON(path.join(dir, 'workspace.json'), {}).name);
    if (newMedia) patch.media = true;
    if (Object.values(patch).some(v => v === true || (Array.isArray(v) && v.length))) this.onApply && this.onApply(patch);
    return { sent, got };
  }
  applyLocal(kind, o, patch) {
    // A change saved on this PC while this sync was running is newer: keep it (it's sent next round)
    if (kind === 'docs' || kind === 'playlists') { const cur = readJSON(this.store.p(kind, o.id + '.json'), null); if (cur && (cur.modified || 0) > (o.modified || 0)) return; }
    if (kind === 'docs') { writeAtomic(this.store.p('docs', o.id + '.json'), JSON.stringify(o)); patch.docs.push(o); }
    else if (kind === 'playlists') { writeAtomic(this.store.p('playlists', o.id + '.json'), JSON.stringify(o)); patch.playlists.push(o); }
    else if (kind === 'folders') patch.folders.push(o);
    else if (kind === 'themes') patch.themes.push(o);
    else if (kind === 'workspace') patch.campuses.push(o);
  }
  removeLocal(kind, o, patch) {
    if (kind === 'docs') { this.store.binPut('item', o, o.name); try { fs.unlinkSync(this.store.p('docs', o.id + '.json')); } catch (e) {} patch.removeDocs.push(o.id); }
    else if (kind === 'playlists') { this.store.binPut('playlist', Object.assign({}, o, { __docs: [] }), o.name); this.store.tombstone('playlists/' + o.id + '.json'); try { fs.unlinkSync(this.store.p('playlists', o.id + '.json')); } catch (e) {} patch.removePlaylists.push(o.id); }
    else if (kind === 'folders') patch.removeFolders.push(o.id);
  }
  async copy(src, dst, onBytes) {
    const tmp = dst + '.' + process.pid + '.tmp';
    if (!onBytes) { await fsp.copyFile(src, tmp); await fsp.rename(tmp, dst); return; }
    await new Promise((ok, bad) => {
      const r = fs.createReadStream(src, { highWaterMark: 4 << 20 }), w = fs.createWriteStream(tmp, { highWaterMark: 4 << 20 });
      r.on('data', b => onBytes(b.length)); r.on('error', bad); w.on('error', bad); w.on('finish', ok);
      r.pipe(w);
    });
    await fsp.rename(tmp, dst);
  }
  queueMedia(dir, wsId, name, pairs) {
    this.mq = this.mq || []; this.mqKeys = this.mqKeys || new Set();
    const fresh = pairs.filter(([, dst]) => !this.mqKeys.has(dst));
    if (!fresh.length) return;
    fresh.forEach(([, dst]) => this.mqKeys.add(dst));
    this.mq.push({ dir, wsId, name, pairs: fresh });
    this.pumpMedia();
  }
  async pumpMedia() {
    if (this.mqBusy) return; this.mqBusy = true;
    try {
      while (this.mq && this.mq.length) {
        const job = this.mq.shift();
        let got = 0;
        await this.transfer(job.dir, job.wsId, job.name, job.pairs, () => { got++; });
        job.pairs.forEach(([, dst]) => this.mqKeys.delete(dst));
        if (job.dir === 'down' && got && this.onApply) this.onApply({ media: true, docs: [], playlists: [], folders: [], themes: [], campuses: [], removeDocs: [], removePlaylists: [], removeFolders: [] });
      }
    } finally { this.mqBusy = false; }
  }
  // Copy media files, telling the app how far along it is (so a big download isn't a mystery).
  async transfer(dir, wsId, name, pairs, onDone) {
    if (!pairs.length) return;
    const size = f => { try { return fs.statSync(f).size; } catch (e) { return 0; } };
    const t = { dir, id: wsId, name, done: 0, total: pairs.length, bytes: 0, totalBytes: pairs.reduce((n, [src]) => n + size(src), 0) };
    let last = 0;
    const tell = force => { if (force || Date.now() - last > 400) { last = Date.now(); this.status.transfer = Object.assign({}, t); this.publishStatus(true); } };
    tell(true);
    for (const [src, dst] of pairs) {
      t.file = path.basename(src);
      try {
        if (dir === 'up') this.ownWriteAt = Date.now();
        await this.copy(src, dst, n => { t.bytes += n; if (dir === 'up') this.ownWriteAt = Date.now(); tell(); });
        onDone();
      } catch (e) { this.log('shared media', e); }
      t.done++; tell();
    }
    delete this.status.transfer; this.publishStatus();
  }
}

// ---------- Finding a shared folder, for people who don't know where theirs is ----------
const NEW_ROOT = 'ClearStage Shared workspaces';
// Where synced cloud folders live on this PC: OneDrive (work/school and personal) and SharePoint libraries.
function cloudBases() {
  const os = require('os'), env = process.env, out = [];
  const add = (p, label, kind) => { if (p && fs.existsSync(p) && !out.some(o => o.path.toLowerCase() === p.toLowerCase())) out.push({ path: p, label, kind }); };
  for (const k of ['OneDriveCommercial', 'OneDriveConsumer', 'OneDrive']) {
    const p = env[k]; if (!p) continue;
    const b = path.basename(p), org = b.replace(/^OneDrive\s*-\s*/i, '');
    add(p, org && org !== b ? 'OneDrive – ' + org : 'OneDrive', 'onedrive');
    if (org && org !== b) add(path.join(os.homedir(), org), org + ' (SharePoint and Teams)', 'sharepoint');   // synced SharePoint/Teams libraries
  }
  return out;
}
const sameOrInside = (p, base) => { const a = path.resolve(p).toLowerCase(), b = path.resolve(base).toLowerCase(); return a === b || a.startsWith(b + path.sep); };
// What kind of place a folder is, so the app can say how to share it.
function kindOf(root, installSource) {
  if (!root) return { kind: 'none' };
  if (installSource && sameOrInside(root, installSource)) {
    const base = cloudBases().find(b => sameOrInside(root, b.path));
    return { kind: 'install', cloud: base ? base.kind : null, label: base ? base.label : null };
  }
  const base = cloudBases().find(b => sameOrInside(root, b.path));
  if (base) return { kind: base.kind, label: base.label };
  if (/^\\\\/.test(root)) return { kind: 'network', label: 'Network folder' };
  const drive = (root.match(/^([A-Za-z]):/) || [])[1], sys = ((process.env.SystemDrive || 'C:').match(/^([A-Za-z])/) || [])[1];
  if (drive && sys && drive.toUpperCase() !== sys.toUpperCase()) return { kind: 'network', label: 'Drive ' + drive.toUpperCase() + ':' };
  return { kind: 'local', label: 'Only on this PC' };
}
// Look through OneDrive / SharePoint / the install folder for shared-workspace folders (quick, limited search).
async function findRoots(extraDirs, budgetMs = 2500) {
  const t0 = Date.now(), found = new Map(), seen = new Set();
  const SKIP = /^(\.|~|node_modules$|\$recycle|appdata$|windows$|program files|library backups$|user backups$)/i;
  const wsIn = async dir => {
    const names = [];
    let ents = []; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return names; }
    for (const e of ents) if (e.isDirectory()) { const ws = readJSON(path.join(dir, e.name, 'workspace.json'), null); if (ws && ws.id) names.push({ id: ws.id, name: ws.name || e.name, sharedBy: ws.sharedBy || '' }); }
    return names;
  };
  const queue = [];
  for (const d of extraDirs.filter(Boolean)) queue.push({ dir: d, depth: 0 });
  for (const b of cloudBases()) queue.push({ dir: b.path, depth: 0 });
  while (queue.length && Date.now() - t0 < budgetMs && seen.size < 6000) {
    const { dir, depth } = queue.shift();
    const key = dir.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    const base = path.basename(dir);
    if (/shared workspaces$/i.test(base)) { const ws = await wsIn(dir); found.set(key, { path: dir, workspaces: ws }); continue; }
    let ents = []; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
    if (ents.some(e => e.isFile() && e.name === 'workspace.json')) { const parent = path.dirname(dir); if (!found.has(parent.toLowerCase())) found.set(parent.toLowerCase(), { path: parent, workspaces: await wsIn(parent) }); continue; }
    if (depth >= 5) continue;
    for (const e of ents) if (e.isDirectory() && !SKIP.test(e.name)) queue.push({ dir: path.join(dir, e.name), depth: depth + 1 });
  }
  return [...found.values()].sort((a, b) => b.workspaces.length - a.workspaces.length);
}
Shared.cloudBases = cloudBases; Shared.kindOf = kindOf; Shared.findRoots = findRoots; Shared.NEW_ROOT = NEW_ROOT;

Shared.LIB = LIB;
module.exports = { TEAM, isInside, countFiles, Shared, ROOT_NAME, hashOf };
