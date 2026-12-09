// ClearStage – Electron main process.
const { app, BrowserWindow, ipcMain, dialog, screen, desktopCapturer, powerSaveBlocker, Menu, shell, session, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { Store, BG_FOLDER, BG_STOCK, BG_STOCK_NAME, BG_PHOTOS, BG_VIDEOS, writeAtomic: writeAtomicStore } = require('./store');
const stockFolderFor = kind => kind === 'video' ? BG_VIDEOS : BG_PHOTOS;   // STOCK › PHOTOS or STOCK › VIDEOS
const { UserBackups } = require('./userbackup');
const { Importer } = require('./media');
const { Bible } = require('./bible');
const { RemoteServer } = require('./remote');
const { Shared, isInside, countFiles } = require('./shared');
const { LibraryMirror } = require('./libmirror');
const { LibraryBackup } = require('./libbackup');
const { UniversalOutput } = require('./uo');
const { Updater } = require('./updater');
const T = require('./importers');

const APP_DIR = path.join(__dirname, '..');
// A second, separate copy (e.g. "ClearStage Test", made by the test installer) has an instance.json
// next to its .exe: it gets its own data folder, settings, PC identity and phone-remote port, and can
// run at the same time as the normal copy - handy for trying Shared workspaces on one computer.
const INSTANCE = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(path.dirname(process.execPath), 'instance.json'), 'utf8')); return j && j.id && j.name ? j : null; } catch (e) { return null; } })();
const APP_NAME = INSTANCE ? INSTANCE.name.replace(/BetterPresenter/g, 'ClearStage') : 'ClearStage';
app.setName(APP_NAME);
app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));
if (INSTANCE && process.platform === 'win32') app.setAppUserModelId('ClearStage.' + INSTANCE.id);
migrateOldName();

// ClearStage used to be called BetterPresenter. Move the old data folder across (the installer
// normally does this already) and point saved folder paths at the renamed folders.
function migrateOldName() {
  const OLD = /([\\/])BetterPresenter(?=( Test)?([\\/]|$| Shared workspaces))/g;
  const ud = app.getPath('userData');
  const oldUd = path.join(app.getPath('appData'), APP_NAME.replace('ClearStage', 'BetterPresenter'));
  try {
    if (!fs.existsSync(path.join(ud, 'settings.json')) && fs.existsSync(path.join(oldUd, 'settings.json'))) {
      try { if (fs.existsSync(ud)) fs.rmdirSync(ud); fs.renameSync(oldUd, ud); }
      catch (e) { app.setPath('userData', oldUd); return; }   // still in use: keep using the old folder this time
    }
  } catch (e) {}
  // Saved paths (shared folder, backup folders, data folder) that pointed into a "BetterPresenter" folder
  const file = path.join(app.getPath('userData'), 'settings.json');
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8')); let changed = false;
    const fix = v => {
      if (typeof v === 'string' && /^([a-z]:[\\/]|[\\/]{2})/i.test(v) && OLD.test(v)) {
        OLD.lastIndex = 0;
        const n = v.replace(OLD, '$1ClearStage');
        if (!fs.existsSync(v) && fs.existsSync(n)) { changed = true; return n; }
      }
      OLD.lastIndex = 0;
      if (v && typeof v === 'object') for (const k of Object.keys(v)) v[k] = fix(v[k]);
      return v;
    };
    fix(s);
    if (changed) fs.writeFileSync(file, JSON.stringify(s, null, 1));
  } catch (e) {}
}
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// ---- Invites -------------------------------------------------------------------------------------
// "Share with…" emails a link to a small web page that opens clearstage://join#d=… . Clicking it opens
// ClearStage (or passes the link to the one already open), which offers to add the workspace.
const INVITE_PAGE = 'https://jemisaac.github.io/ClearStage/join.html';
let pendingInvite = null;
function parseInvite(argv) {
  const u = (argv || []).map(String).find(a => /^clearstage:/i.test(a)); if (!u) return null;
  try {
    const m = u.match(/[#?&]d=([^&#]+)/); if (!m) return null;
    const d = JSON.parse(Buffer.from(decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return d && typeof d.w === 'string' && typeof d.n === 'string' ? d : null;
  } catch (e) { return null; }
}
pendingInvite = parseInvite(process.argv);
try { if (process.defaultApp && process.argv[1]) app.setAsDefaultProtocolClient('clearstage', process.execPath, [require('path').resolve(process.argv[1])]); else app.setAsDefaultProtocolClient('clearstage'); } catch (e) {}
const defaultPort = () => (INSTANCE && INSTANCE.remotePort) || 8765;

// Let ClearStage's own pages treat its media files as their own, so video thumbnails and the
// sound meters can read them. Websites shown inside ClearStage are not affected.
app.commandLine.appendSwitch('allow-file-access-from-files');
// Windows hands videos straight to the graphics card ("overlays"). Screen capture can't see those, so the
// Live preview (a capture of the output window) flashed black every few seconds on video slides.
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-direct-composition-video-overlays');
let store, importer, bible, remote, ub, shared, mirror, libBackup, uo, sessionTimer = null;
let uoController = null, uoLive = null, uoBlocked = null, lastOut = null, uoOutputOff = false;   // lastOut: whatever the screens show now (from this PC or the other one)   // universal output: another PC using THIS PC's screens
let updateInfo = null, forceClose = false;
let operatorWin = null, outputWin = null, appClosing = false;
let liveState = { payload: null, at: 0 };
let remoteSnapshot = { playlist: null, docs: {}, live: null, library: null };
let lastOutputStatus = {};
let recovered = null;
const watchers = new Map();

const lockFile = () => path.join(app.getPath('userData'), 'running.lock');
const logFile = () => path.join(app.getPath('userData'), 'logs', 'clearstage.log');
function log(...a) {
  try { fs.mkdirSync(path.dirname(logFile()), { recursive: true }); fs.appendFileSync(logFile(), new Date().toISOString() + ' ' + a.map(x => x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n'); } catch (e) {}
}
process.on('uncaughtException', e => log('uncaught', e));
process.on('unhandledRejection', e => log('unhandled', e));

const mediaBase = () => pathToFileURL(store.p('media') + path.sep).href;
const thumbsBase = () => pathToFileURL(store.p('thumbs') + path.sep).href;

function displays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: (d.label || ('Display ' + (i + 1))) + ' — ' + d.size.width + '×' + d.size.height + (d.id === primary ? ' (main)' : ''), primary: d.id === primary, bounds: d.bounds }));
}

function createOperator() {
  operatorWin = new BrowserWindow({
    width: 1500, height: 900, minWidth: 1100, minHeight: 680, show: false, backgroundColor: '#11151d', title: APP_NAME,
    icon: path.join(APP_DIR, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(APP_DIR, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: true }
  });
  operatorWin.removeMenu();
  // Spelling: Australian English, and a right-click menu with suggestions in any text box
  try { const langs = operatorWin.webContents.session.availableSpellCheckerLanguages || []; const want = ['en-AU', 'en-GB', 'en-US'].filter(l => !langs.length || langs.includes(l)); if (want.length) operatorWin.webContents.session.setSpellCheckerLanguages([want[0]]); } catch (e) {}
  operatorWin.webContents.on('context-menu', (e, params) => {
    if (!params.isEditable) return;
    const items = [];
    if (params.misspelledWord) {
      for (const s of params.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => operatorWin.webContents.replaceMisspelling(s) });
      if (!params.dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false });
      items.push({ label: 'Add “' + params.misspelledWord + '” to the dictionary', click: () => operatorWin.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' });
    }
    items.push({ role: 'cut', label: 'Cut' }, { role: 'copy', label: 'Copy' }, { role: 'paste', label: 'Paste' }, { type: 'separator' }, { role: 'selectAll', label: 'Select all' });
    Menu.buildFromTemplate(items).popup({ window: operatorWin });
  });
  // A link or picture dropped from a browser must never replace the app with a web page
  operatorWin.webContents.on('will-navigate', e => { if (!/operator\.html/.test(e.url || '')) e.preventDefault(); });
  operatorWin.loadFile(path.join(APP_DIR, 'ui', 'operator.html'));
  operatorWin.once('ready-to-show', () => { operatorWin.maximize(); operatorWin.show(); });
  operatorWin.webContents.on('did-finish-load', () => { const z = +(store.settings.uiScale || 1); if (z !== 1) operatorWin.webContents.setZoomFactor(z); setTimeout(syncPreview, 1200); });
  operatorWin.on('moved', () => { if (outputWin && !outputWin.isDestroyed()) { const b = outputBounds(); if (b.sameScreen && outputWin.isFullScreen()) { closeOutput(); createOutput(); } } });
  operatorWin.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') operatorWin.webContents.toggleDevTools();
  });
  // Ask before closing, then make sure the last edits are saved.
  let closeConfirmed = false, askingClose = false;
  operatorWin.on('close', e => {
    if (closeConfirmed) { if (outputWin && !outputWin.isDestroyed()) outputWin.destroy(); return; }
    e.preventDefault();
    if (forceClose) return finishClose();               // closing for an update: just save and go
    const showing = outputWin && !outputWin.isDestroyed();
    const wc = operatorWin.webContents;
    // Ask inside the app (matches the rest of ClearStage). If the window isn't responding,
    // fall back to the standard Windows question so you can always close it.
    if (wc.isCrashed() || wc.isLoading()) return nativeAsk();
    if (askingClose) return;
    askingClose = true;
    let answered = false;
    const fallback = setTimeout(() => { if (!answered) { askingClose = false; nativeAsk(); } }, 4000);
    wc.executeJavaScript('window.App && App.confirmClose ? App.confirmClose(' + (showing ? 'true' : 'false') + ') : true')
      .then(yes => { answered = true; clearTimeout(fallback); askingClose = false; if (yes) finishClose(); })
      .catch(() => { answered = true; clearTimeout(fallback); askingClose = false; nativeAsk(); });
    // The in-app question answers within a moment; the timer only matters if the page is frozen.
    wc.executeJavaScript('1').then(() => { /* page alive: wait for the person, not the timer */ clearTimeout(fallback); }).catch(() => {});
    function nativeAsk() {
      const choice = dialog.showMessageBoxSync(operatorWin, {
        type: 'question', buttons: ['Close ClearStage', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
        title: 'Close ClearStage?', message: 'Are you sure you want to close ClearStage?',
        detail: showing ? 'The output is on — closing will take everything off the screens.' : 'Everything you have done is saved.'
      });
      if (choice === 0) finishClose();
    }
  });
  function finishClose() {
    closeConfirmed = true;
    appClosing = true;
    try { store.saveSettings({ resumeOutput: outputWin && !outputWin.isDestroyed() }); } catch (e) {}   // reopen with the output on if it was on
    const done = () => { if (operatorWin && !operatorWin.isDestroyed()) operatorWin.close(); };
    Promise.race([operatorWin.webContents.executeJavaScript('window.S && S.flush ? S.flush() : true').catch(() => {}), new Promise(r => setTimeout(r, 1500))])
      .then(() => setTimeout(done, 150));
  }
  operatorWin.on('closed', () => { operatorWin = null; closePreviewOut(); app.quit(); });
  operatorWin.webContents.on('render-process-gone', (e, d) => { log('operator gone', d); if (d.reason !== 'clean-exit') operatorWin.reload(); });
}

function outputBounds() {
  const s = store.settings;
  const all = screen.getAllDisplays();
  const opDisplay = operatorWin && !operatorWin.isDestroyed() ? screen.getDisplayMatching(operatorWin.getBounds()) : screen.getPrimaryDisplay();
  let target = all.find(d => d.id === s.outputDisplayId);
  if (!target && all.length > 1) target = all.find(d => d.id !== opDisplay.id);
  // Never cover the control window: if the output would land on the same screen, show it in a window instead.
  const sameScreen = target && target.id === opDisplay.id;
  return { target, windowed: s.outputWindowed || !target || sameScreen, sameScreen };
}

function createOutput() {
  if (outputWin && !outputWin.isDestroyed()) return outputWin;
  closePreviewOut();
  const { target, windowed } = outputBounds();
  const opts = {
    show: false, backgroundColor: '#000000', title: APP_NAME + ' Output', frame: windowed, autoHideMenuBar: true,
    icon: path.join(APP_DIR, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(APP_DIR, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  };
  if (windowed) Object.assign(opts, { width: 960, height: 540 + 30, useContentSize: true });
  else Object.assign(opts, { x: target.bounds.x, y: target.bounds.y, width: target.bounds.width, height: target.bounds.height, fullscreen: true, skipTaskbar: true, alwaysOnTop: true });
  outputWin = new BrowserWindow(opts);
  if (!store.settings.resumeOutput) try { store.saveSettings({ resumeOutput: true }); } catch (e) {}   // reopen with it on, however ClearStage ends
  const thisOut = outputWin;
  outputWin.removeMenu();
  outputWin.loadFile(path.join(APP_DIR, 'ui', 'output.html'));
  outputWin.once('ready-to-show', () => { if (!windowed) outputWin.setFullScreen(true); outputWin.showInactive(); });
  outputWin.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'Escape' || (input.control && input.key.toLowerCase() === 'o'))) { e.preventDefault(); outputOff(); sendOp('output:state', { open: false }); }
  });
  outputWin.on('closed', () => { if (outputWin !== thisOut && outputWin && !outputWin.isDestroyed()) return; outputWin = null; sendOp('output:state', { open: false }); if (remote) remote.uoBroadcast('outstate', outInfo()); setTimeout(syncPreview, 60); });
  outputWin.webContents.on('render-process-gone', (e, d) => { log('output gone', d); setTimeout(() => { if (outputWin && !outputWin.isDestroyed()) outputWin.destroy(); createOutput(); }, 300); });
  outputWin.webContents.on('did-finish-load', () => {
    outputWin.webContents.send('output:init', { mediaBase: mediaBase(), settings: store.settings, library: store.loadAll().library });
    const showNow = lastOut || liveState.payload;
    if (showNow) outputWin.webContents.send('live:set', Object.assign({}, showNow, { transition: { type: 'cut' }, resume: true }));
    sendOp('output:state', { open: true, windowed });
    if (remote) setTimeout(() => remote.uoBroadcast('outstate', outInfo()), 300);
  });
  return outputWin;
}
// The person turned the output off (not ClearStage closing): next start opens without it
function outputOff() { closeOutput(); if (store.settings.resumeOutput) try { store.saveSettings({ resumeOutput: false }); } catch (e) {} }
function closeOutput() { if (outputWin && !outputWin.isDestroyed()) outputWin.destroy(); outputWin = null; setTimeout(syncPreview, 60); }

// ---------- Output off: media still plays on this PC ----------
// A hidden copy of the output keeps videos, songs and timers running (sound comes out of this PC),
// so the transport, the level meters and the Live preview keep working with no screen showing anything.
// Not while another PC is using this PC's screens, or while this PC sends its output to another PC (the sound plays there).
let previewWin = null;
// Frames of that hidden copy, sent to the Live preview while it asks for them (at most 25 a second)
let pvFrames = false, pvFrameImg = null, pvFrameTimer = null, pvFrameAt = 0;
function sendPvFrame() {
  pvFrameTimer = null; const img = pvFrameImg; pvFrameImg = null;
  if (!img || !pvFrames || img.isEmpty()) return;
  pvFrameAt = Date.now();
  try { sendOp('preview:frame', img.toJPEG(82)); } catch (e) {}
}
const outputAlive = () => !!(outputWin && !outputWin.isDestroyed());
const previewWanted = () => !outputAlive() && !(uo && uo.target) && !uoController && store && store.settings.previewWhenOff !== false && !!(operatorWin && !operatorWin.isDestroyed());
function createPreviewOut() {
  if (previewWin && !previewWin.isDestroyed()) return previewWin;
  previewWin = new BrowserWindow({
    show: false, width: 1280, height: 720, useContentSize: true, skipTaskbar: true, focusable: false, frame: false, paintWhenInitiallyHidden: true, backgroundColor: '#000000', title: APP_NAME + ' Preview',
    webPreferences: { preload: path.join(APP_DIR, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', offscreen: true }
  });
  const me = previewWin;
  me.removeMenu();
  // Drawn off screen: its picture goes to the Live preview, so it moves just like a real output
  try { me.webContents.setFrameRate(30); } catch (e) {}
  me.webContents.on('paint', (e, dirty, img) => { if (previewWin !== me || !pvFrames) return; pvFrameImg = img; if (!pvFrameTimer) pvFrameTimer = setTimeout(sendPvFrame, Math.max(0, 40 - (Date.now() - pvFrameAt))); });
  me.loadFile(path.join(APP_DIR, 'ui', 'output.html'), { query: { preview: '1' } });
  me.webContents.on('did-finish-load', () => {
    if (me.isDestroyed()) return;
    me.webContents.send('output:init', { mediaBase: mediaBase(), settings: store.settings, library: store.loadAll().library });
    const showNow = lastOut || (liveState && liveState.payload);
    if (showNow) me.webContents.send('live:set', Object.assign({}, showNow, { transition: { type: 'cut' }, resume: true }));
    sendOp('output:preview', true);
  });
  me.webContents.on('render-process-gone', (e, d) => { log('preview gone', d); if (previewWin === me) { previewWin = null; try { me.destroy(); } catch (x) {} setTimeout(syncPreview, 500); } });
  me.on('closed', () => { if (previewWin === me) { previewWin = null; sendOp('output:preview', false); } });
  return me;
}
function closePreviewOut() { const w = previewWin; previewWin = null; if (w && !w.isDestroyed()) w.destroy(); sendOp('output:preview', false); }
function syncPreview() { if (previewWanted()) createPreviewOut(); else if (previewWin) closePreviewOut(); }
function closeOutputIfNotWanted() { if (uo && uo.target && !store.settings.uoAlsoHere) { outputOff(); sendOp('output:state', { open: false }); } }

// ---------- Universal output: another PC showing on this PC's screens ----------
// What this PC's output looks like right now, so the controlling PC can see (and set) the same size/screen.
function outInfo() {
  const open = !!(outputWin && !outputWin.isDestroyed());
  const b = outputBounds(), win = open ? outputWin.getContentBounds() : null;
  return { open, windowed: !!b.windowed, display: b.target ? b.target.label : null, size: win ? [win.width, win.height] : b.target ? [b.target.bounds.width, b.target.bounds.height] : null,
    chosen: store.settings.outputDisplayId || null, displays: displays().map(d => ({ id: d.id, label: d.label })) };
}
function handleUO(type, msg, from) {
  const name = String((msg && msg.name) || from || 'Another PC').slice(0, 40);
  if (type === 'take') { uoBlocked = null; uoOutputOff = false; uoController = { name, at: Date.now() }; remote.uoBroadcast('taken', { by: name }); sendOp('uo:controlled', uoController); syncPreview(); return Object.assign({ ok: true, name: shared.pcName() }, outInfo()); }
  if (type === 'release') { if (uoController && uoController.name === name) { uoController = null; uoLive = null; sendOp('uo:controlled', null); syncPreview(); } return { ok: true }; }
  if (uoBlocked === name) return { ok: false, error: 'taken', message: shared.pcName() + ' disconnected you' };
  if (!uoController || uoController.name !== name) { uoController = { name, at: Date.now() }; sendOp('uo:controlled', uoController); syncPreview(); }
  if (type === 'live') {
    uoLive = msg.payload || null; lastOut = uoLive;
    if (!outputWin || outputWin.isDestroyed()) { if (!uoOutputOff) createOutput(); }   // shown once the window has loaded (unless the other PC turned the output off)
    else sendOut('live:set', uoLive);
    if (uoLive) sendOp('uo:mirror', uoLive);                         // this PC's window shows what the other PC put up
    return { ok: true };
  }
  if (type === 'cmd') {
    const c = msg.cmd || {};
    // The other PC can turn this PC's output on and off too
    if (c.action === 'window') {
      uoOutputOff = c.op === 'close';
      if (c.op === 'close') { outputOff(); sendOp('output:state', { open: false }); remote.uoBroadcast('outstate', outInfo()); }
      else if (!outputWin || outputWin.isDestroyed()) createOutput();
      return { ok: true, open: c.op !== 'close' };
    }
    // ...and choose which of this PC's screens it uses, full screen or in a window (same as its own Settings)
    if (c.action === 'screen') {
      const patch = { outputWindowed: !!c.windowed };
      if (!c.windowed) patch.outputDisplayId = c.displayId || null;
      const cs = Object.assign({}, store.settings.campusSettings || {}), camp = store.settings.campus;
      if (camp) { cs[camp] = Object.assign({}, cs[camp], patch); patch.campusSettings = cs; }
      store.saveSettings(patch);
      const wasOpen = !!(outputWin && !outputWin.isDestroyed());
      closeOutput(); if (wasOpen || !uoOutputOff) createOutput();
      return { ok: true };
    }
    sendOut('output:cmd', c); return { ok: true };
  }
  return { ok: false };
}
// Let PCs that share a folder find this one: a small note in the shared folder while it's allowed
function publishScreen() {
  try {
    const root = (store.settings.shared || {}).root; if (!root || !fs.existsSync(root)) return;
    const dir = path.join(root, '.screens'), f = path.join(dir, shared.pcId() + '.json');
    if (!(store.settings.uo || {}).allow) { if (fs.existsSync(f)) fs.unlinkSync(f); return; }
    fs.mkdirSync(dir, { recursive: true });
    const info = remote.info();
    fs.writeFileSync(f, JSON.stringify({ id: shared.pcId(), name: shared.pcName(), urls: (info.urls || []).slice(0, 4), port: info.port, pin: !!(store.settings.uo || {}).pin, at: Date.now(), version: app.getVersion() }));
  } catch (e) { log('publish screen', e.message); }
}
function uoScreens() {
  const out = [];
  try {
    const root = (store.settings.shared || {}).root, dir = root && path.join(root, '.screens');
    if (dir && fs.existsSync(dir)) for (const n of fs.readdirSync(dir)) {
      let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (e) { continue; }
      if (!j || j.id === shared.pcId() || Date.now() - (j.at || 0) > 15 * 60 * 1000 || !(j.urls || []).length) continue;
      out.push({ name: j.name, url: j.urls[0], urls: j.urls, pin: j.pin, seen: j.at, found: true });
    }
  } catch (e) {}
  const t = store.settings.uoTarget; if (t && t.url && !out.some(o => (o.urls || [o.url]).includes(uo.base(t) + '/') || o.url === t.url)) out.push({ name: t.name || t.url, url: t.url, pin: !!t.pin, saved: true });
  return out;
}
function sendOp(ch, data) { if (operatorWin && !operatorWin.isDestroyed()) operatorWin.webContents.send(ch, data); }
function sendOut(ch, data) {
  if (outputWin && !outputWin.isDestroyed()) outputWin.webContents.send(ch, data);
  else if (previewWin && !previewWin.isDestroyed()) previewWin.webContents.send(ch, data);
}


// ---------- Watched folders ----------
function setWatches(list) {
  for (const [id, w] of watchers) if (!list.some(l => l.id === id && l.folder === w.folder)) { clearInterval(w.timer); watchers.delete(id); }
  for (const l of list) {
    if (watchers.has(l.id) || !l.folder) continue;
    const w = { folder: l.folder, known: null, timer: null };
    const scan = () => {
      let files;
      try { files = fs.readdirSync(l.folder).filter(n => !n.startsWith('.') && !n.startsWith('~$')).map(n => path.join(l.folder, n)).filter(f => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } }); }
      catch (e) { return; }
      const sig = files.map(f => { try { return f + ':' + fs.statSync(f).mtimeMs; } catch (e) { return f; } }).sort().join('|');
      if (sig !== w.known) { w.known = sig; sendOp('watch:changed', { id: l.id, folder: l.folder, files: files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) }); }
    };
    scan();
    w.timer = setInterval(scan, 4000);
    watchers.set(l.id, w);
  }
}

// ---------- Remote ----------
let discovery = null;
async function startRemote() {
  const r = store.settings.remote || {};
  if (!r.enabled && !(store.settings.uo || {}).allow) { remote.stop(); if (discovery) discovery.stop(); return remote.info(); }
  try {
    const info = await remote.start(r.port || defaultPort());
    // Let phones find this PC by name, and see the other ClearStage PCs on the network
    try {
      if (!discovery) { const { Discovery } = require('./discovery'); const { lanList } = require('./remote'); discovery = new Discovery({ lanList, log, getInfo: () => ({ name: shared.pcName(), port: remote.port, version: app.getVersion(), pin: !!(store.settings.remote || {}).pin }) }); remote.getPeers = () => discovery.list(); remote.getLocalNames = () => discovery.names(); remote.getNameState = () => discovery.mdnsState || 'starting'; }
      if (r.enabled) discovery.start(); else discovery.stop();
    } catch (e) { log('discovery', e.message); }
    return Object.assign(info, discovery && r.enabled ? { localNames: discovery.names() } : {});
  }
  catch (e) { log('remote', e); return Object.assign(remote.info(), { error: 'Port ' + (r.port || defaultPort()) + ' is busy. Choose another in Settings.' }); }
}

// Windows Firewall: is the remote allowed in, and a one-click fix (asks for admin).
function runPS(script, timeout) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve(null);
    const { spawn } = require('child_process');
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true });
    let out = ''; ps.stdout.on('data', d => out += d); ps.stderr.on('data', () => {});
    const t = setTimeout(() => { try { ps.kill(); } catch (e) {} resolve(null); }, timeout || 20000);
    ps.on('close', () => { clearTimeout(t); resolve(out.trim()); });
    ps.on('error', () => { clearTimeout(t); resolve(null); });
  });
}
const psq = v => "'" + String(v).replace(/'/g, "''") + "'";
async function firewallCheck() {
  if (process.platform !== 'win32') return { supported: false };
  const out = await runPS(`$ErrorActionPreference='SilentlyContinue'
$exe=${psq(process.execPath)}
$rules=@(Get-NetFirewallApplicationFilter -Program $exe | Get-NetFirewallRule) + @(Get-NetFirewallRule -DisplayName 'ClearStage Remote*')
$rules=@($rules | Where-Object { $_ -and $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' })
$prof=(Get-NetConnectionProfile | ForEach-Object { $_.NetworkCategory.ToString() }) -join ','
[pscustomobject]@{ block=@($rules | Where-Object { $_.Action -eq 'Block' }).Count; allow=@($rules | Where-Object { $_.Action -eq 'Allow' }).Count; profile=$prof } | ConvertTo-Json -Compress`);
  try { return Object.assign({ supported: true }, JSON.parse(out)); } catch (e) { return { supported: true, unknown: true }; }
}
async function firewallFix() {
  if (process.platform !== 'win32') return { supported: false };
  const port = (store.settings.remote || {}).port || defaultPort();
  const inner = `$ErrorActionPreference='SilentlyContinue'
$exe=${psq(process.execPath)}
Get-NetFirewallApplicationFilter -Program $exe | Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' } | Remove-NetFirewallRule
Remove-NetFirewallRule -DisplayName 'ClearStage Remote*'
New-NetFirewallRule -DisplayName 'ClearStage Remote (app)' -Direction Inbound -Action Allow -Program $exe -Profile Any | Out-Null
New-NetFirewallRule -DisplayName 'ClearStage Remote (port ${port})' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -Profile Any | Out-Null
New-NetFirewallRule -DisplayName 'ClearStage Remote (finding PCs)' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 8766,5353 -Profile Any | Out-Null`;
  const enc = Buffer.from(inner, 'utf16le').toString('base64');
  const out = await runPS(`try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${enc}' -ErrorAction Stop; 'ok' } catch { 'cancelled' }`, 120000);
  const after = await firewallCheck();
  return Object.assign({ result: out === 'ok' ? 'ok' : 'cancelled' }, after);
}

// ---------- IPC ----------
// ---------- App updates ----------
// New versions come from GitHub Releases (see updater.js and "updateRepo" in package.json).
// A newer version is downloaded in the background, then installed when you press Update now
// or, by itself, when ClearStage closes.
let updater = null;
function getUpdater() {
  if (!updater) {
    let repo = ''; try { repo = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).updateRepo || ''; } catch (e) {}
    const { net } = require('electron');
    updater = new Updater({ repo, current: app.getVersion(), dir: path.join(process.env.LOCALAPPDATA || app.getPath('temp'), 'ClearStage', 'updates', INSTANCE ? INSTANCE.id : 'main'), fetch: (u, o) => net.fetch(u, o), log });
  }
  return updater;
}
async function checkUpdate() {
  const was = updateInfo || {};
  const info = await getUpdater().check();
  updateInfo = Object.assign({}, info, { started: was.started });
  if (updateInfo.available && updateInfo.ready && !(was.ready && was.version === updateInfo.version)) sendOp('update:available', updateInfo);
  return updateInfo;
}
// Run the installer from the downloaded update. It's started through
// "cmd start" so it's completely separate from ClearStage (it keeps going after the app closes),
// and the script is passed encoded so no quoting can break it.
function runInstaller(quiet) {
  if (!updateInfo || !updateInfo.source || process.platform !== 'win32') return false;
  const setup = path.join(updateInfo.source, 'app', 'setup');
  if (!fs.existsSync(path.join(setup, 'install.ps1'))) { log('update: installer missing', setup); return false; }
  updateInfo.started = true;
  const { spawn } = require('child_process');
  const env = Object.assign({}, process.env, { BP_SETUP: setup, BP_UPDATE: '1' }, quiet ? { BP_QUIET: '1' } : {}, INSTANCE ? { BP_INSTANCE: INSTANCE.id } : {});
  delete env.BP_FRESH;
  const script = "& ([scriptblock]::Create([IO.File]::ReadAllText($env:BP_SETUP + '\\install.ps1')))";
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  // Always hidden: the installer shows its own progress window (or nothing at all when updating on close)
  const line = '/d /c start "ClearStage update" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ' + enc;
  // Start it OUTSIDE the install folder - Windows won't let the installer replace a folder a program is sitting in
  const cwd = process.env.LOCALAPPDATA || require('os').tmpdir();
  try {
    const child = spawn(process.env.ComSpec || 'cmd.exe', [line], { env, cwd, detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
    child.unref();
    log('update: installer started' + (quiet ? ' (quiet)' : ''), updateInfo.version);
    return true;
  } catch (e) { log('update: could not start installer', e); updateInfo.started = false; return false; }
}
// Close ClearStage for an update (saves first, no "are you sure?")
function quitForUpdate() { forceClose = true; if (operatorWin && !operatorWin.isDestroyed()) operatorWin.close(); else app.quit(); }

function ipc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => { try { return await fn(...a); } catch (err) { log(ch, err); return { __error: err.message || String(err) }; } });
  h('init', async () => Object.assign(store.loadAll(), { goneDocs: (() => { try { return Object.keys(JSON.parse(fs.readFileSync(store.p('deleted.json'), 'utf8'))).filter(k => k.startsWith('docs/')).map(k => k.slice(5, -5)); } catch (e) { return []; } })(), invite: pendingInvite, mediaBase: mediaBase(), thumbsBase: thumbsBase(), displays: displays(), recovered, version: app.getVersion(), remote: remote.info(), appDir: APP_DIR, instance: INSTANCE }));
  const kick = () => { if (shared) shared.kick(); };
  const kickLib = () => { if (mirror) mirror.kick(); };
  h('save:doc', d => { store.saveDoc(d); kick(); if (d && d.scope === 'library') kickLib(); });
  h('delete:doc', (id, noBin) => { store.deleteDoc(id, noBin); kick(); kickLib(); });
  h('save:playlist', (p, opts) => {
    // Editing a playlist that's open on screen always keeps it, even if it was marked deleted (e.g. by another PC):
    // clear the mark and save, so changes are never silently thrown away.
    if (store.savePlaylist(p, opts) === false) { log('playlist was marked deleted but is being edited: keeping it', p.name, p.id); p.restoredAt = Date.now(); store.savePlaylist(p, { restore: true }); }
    kick(); return true;
  });
  h('delete:playlist', id => { store.deletePlaylist(id); kick(); });
  h('save:library', l => { store.saveLibrary(l); sendOut('library', l); kick(); kickLib(); });
  // The Library as real folders (Data\Library) - open it, check it, or catch up now
  h('libfolder:open', async () => { fs.mkdirSync(mirror.root(), { recursive: true }); await mirror.run(); return shell.openPath(mirror.root()); });
  h('libfolder:reveal', async (kind, id) => {
    if (store.settings.libraryFolder === false) return 'The Library folder is turned off (Settings → Backups & data)';
    await mirror.run();
    const p = mirror.pathOf(kind, id);
    if (!p || !fs.existsSync(p)) return 'Not in the Library folder yet — try again in a moment';
    if (kind === 'folder') { const err = await shell.openPath(p); return err || null; }
    shell.showItemInFolder(p); return null;
  });
  h('save:settings', async s => {
    const wasLib = store.settings.libraryFolder;
    const moved = store.saveSettings(s);
    sendOut('settings', store.settings);
    syncPreview();
    if (moved || wasLib !== store.settings.libraryFolder) mirror.start();
    const r = await startRemote();
    return { moved, remote: r, data: moved ? Object.assign(store.loadAll(), { mediaBase: mediaBase(), thumbsBase: thumbsBase() }) : null };
  });
  h('import:files', (paths, opts) => importer.importFiles(paths, Object.assign({ library: store.loadAll().library, defaults: store.settings.importDefaults, pptxMode: (store.settings.importDefaults || {}).pptxMode }, opts || {}), (opts || {}).job ? p => sendOp('import:progress', Object.assign({ job: opts.job }, p)) : null));
  h('import:reimport', (doc, mode, job) => importer.reimport(doc, mode, job ? (frac, stage) => sendOp('import:progress', { job, i: 0, total: 1, name: doc.name, frac, stage }) : null));
  h('save:png', dataUrl => importer.savePngData(dataUrl));
  h('media:copyIn', p => importer.copyIn(p));
  h('save:thumb', (id, dataUrl) => { const b64 = String(dataUrl).split(',')[1] || ''; fs.writeFileSync(store.p('thumbs', id + '.png'), Buffer.from(b64, 'base64')); return id + '.png'; });
  h('read:file', p => fs.readFileSync(p).toString('base64'));
  h('dialog:open', async opts => (await dialog.showOpenDialog(operatorWin, Object.assign({ properties: ['openFile', 'multiSelections'] }, opts || {}))).filePaths);
  h('dialog:folder', async () => (await dialog.showOpenDialog(operatorWin, { properties: ['openDirectory', 'createDirectory'] })).filePaths[0] || null);
  h('bible:passage', (ref, tr) => bible.passage(ref, tr));
  h('bible:translations', () => bible.translations());
  h('bible:apiList', key => bible.listApiBibles(key));
  h('bible:freeList', () => bible.freeList());
  // ---- Built-in backgrounds (photos and looping videos that come with ClearStage) ----
  const bgDir = path.join(APP_DIR, 'assets', 'backgrounds');
  h('log', (...a) => { log('app:', ...a.map(x => String(x).slice(0, 300))); return true; });
  h('libfolder:rescan', () => { if (mirror) mirror.rescan(); return true; });
  h('bg:refresh', async () => {
    try {
      const r = await refreshStock(p => sendOp('import:progress', { job: 'stock', label: 'Refreshing stock backgrounds', i: p.i, total: p.total, name: p.name }));
      sendOp('import:progress', { job: 'stock', done: true, message: r.added || r.repaired ? 'Stock backgrounds refreshed' : 'Stock backgrounds were already complete' });
      sendOp('data:reload', Object.assign(store.loadAll(), { mediaBase: mediaBase(), thumbsBase: thumbsBase() }));
      if (mirror) mirror.kick(); if (shared) shared.kick();
      return r;
    } catch (e) { log('bg refresh', e); return { error: e.message }; }
  });
  h('bg:list', () => {
    let man = { items: [] }; try { man = JSON.parse(fs.readFileSync(path.join(bgDir, 'manifest.json'), 'utf8')); } catch (e) {}
    return (man.items || []).filter(i => fs.existsSync(path.join(bgDir, i.file))).map(i => Object.assign({}, i, { path: path.join(bgDir, i.file), url: pathToFileURL(path.join(bgDir, i.file)).href, thumbUrl: pathToFileURL(path.join(bgDir, i.thumb)).href }));
  });
  h('bg:use', async id => {
    let man = { items: [] }; try { man = JSON.parse(fs.readFileSync(path.join(bgDir, 'manifest.json'), 'utf8')); } catch (e) {}
    const it = (man.items || []).find(i => i.id === id); if (!it) throw new Error('That background is missing');
    const file = await importer.copyIn(path.join(bgDir, it.file));      // stored like any other media, so it works offline and syncs
    return { file, kind: it.kind, title: it.title, path: path.join(bgDir, it.file) };
  });
  // Windows' own time and date formats (Settings → Time & language → Region), for the "Automatic" clock
  let sysClock = null;
  h('clock:system', async () => {
    if (sysClock) return sysClock;
    const out = { locale: app.getSystemLocale ? app.getSystemLocale() : app.getLocale() };
    if (process.platform === 'win32') {
      await new Promise(res => require('child_process').execFile('reg', ['query', 'HKCU\\Control Panel\\International'], { windowsHide: true, timeout: 4000 }, (e, so) => {
        if (!e) for (const m of String(so).matchAll(/^\s+(sShortTime|sTimeFormat|sShortDate|sLongDate)\s+REG_SZ\s+(.*)$/gm)) out[m[1]] = m[2].trim();
        res();
      }));
    }
    return (sysClock = out);
  });
  h('open:url', u => { if (/^https:\/\/[a-z0-9.-]+\//i.test(String(u))) shell.openExternal(u); return true; });
  h('bible:download', async () => { await bible.loadKjv(); return bible.translations(); });
  h('bible:importFile', p => { bible.importKjvFile(p); return bible.translations(); });
  h('capture:sources', async () => (await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false })).map(s => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() })));
  // A still picture of a window (used for slide thumbnails of live app windows).
  // One file per window element, overwritten each time (so it never piles up).
  h('capture:snapshot', async (sourceId, elId) => {
    const list = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 1280, height: 720 }, fetchWindowIcons: false });
    const s = list.find(x => x.id === sourceId); if (!s || s.thumbnail.isEmpty()) return null;
    const name = 'snap-' + String(elId || 'x').replace(/[^\w-]/g, '') + '.jpg';
    fs.writeFileSync(store.p('media', name), s.thumbnail.toJPEG(85));
    return name;
  });
  // The output window as a video source, so the live preview can show exactly what's on the screens.
  h('preview:frames', on => { pvFrames = !!on; if (!pvFrames) pvFrameImg = null; else if (previewWin && !previewWin.isDestroyed()) previewWin.webContents.invalidate(); return !!(previewWin && !previewWin.isDestroyed()); });
  h('output:preview', () => { syncPreview(); return !!(previewWin && !previewWin.isDestroyed()); });
  h('output:sourceId', () => (outputWin && !outputWin.isDestroyed() && outputWin.isVisible()) ? outputWin.getMediaSourceId() : null);
  h('displays', () => displays());
  // While this PC drives another PC's screens, its own output window only opens if asked to ("also show here").
  const localOutputWanted = () => !(uo && uo.target) || !!store.settings.uoAlsoHere;
  h('output:open', () => { if (localOutputWanted()) createOutput(); return true; });
  h('output:close', () => { outputOff(); return true; });
  h('output:reopen', () => { closeOutput(); if (localOutputWanted()) createOutput(); return true; });
  h('live:set', payload => {
    liveState = { payload, at: Date.now() };
    if (uo && uo.target) uo.live(payload);
    // This PC and a PC using its screens can both control them: the latest change shows, and the other PC's window follows along
    if (localOutputWanted()) { lastOut = payload; sendOut('live:set', payload); }
    if (uoController) remote.uoBroadcast('live', payload);
    remote.broadcast('live', payload);
    // Remember what's live for crash recovery — written a moment later so clicking slides never waits on the disk.
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(() => store.saveSession({ live: payload, at: Date.now(), playlistId: payload && payload.playlistId, campus: payload && payload.campus }), 600);
    return true;
  });
  // What was dropped: files as they are, folders with every file inside them (looked into a few levels deep).
  // Only read here - files are copied in by the import, the originals are never moved, changed or linked.
  // Files or a folder copied in File Explorer (Ctrl C there, Ctrl V here)
  h('clipboard:files', () => {
    const out = [];
    try {
      if (process.platform === 'win32') {
        const b = clipboard.readBuffer('FileNameW');
        const p = b && b.length ? b.toString('utf16le').replace(/\0+$/, '').split('\0')[0] : '';
        if (p && fs.existsSync(p)) out.push(p);
      } else {
        const u = clipboard.read('public.file-url') || ''; if (u.startsWith('file://')) { const p = decodeURIComponent(u.replace('file://', '')); if (fs.existsSync(p)) out.push(p); }
      }
    } catch (e) {}
    return out;
  });
  // Copying inside ClearStage: forget what was copied in File Explorer, so Ctrl V pastes ours
  h('clipboard:mark', () => { try { clipboard.writeText('ClearStage items'); } catch (e) {} return true; });
  h('paths:expand', async list => {
    const out = [], skip = /^(\.|~\$)|^(desktop\.ini|thumbs\.db)$/i;
    const walk = (dir, depth, acc) => { let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; } ents.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); for (const e of ents) { if (skip.test(e.name)) continue; const p = path.join(dir, e.name); if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1, acc); } else acc.push(p); } };
    for (const p of list || []) { let st; try { st = fs.statSync(p); } catch (e) { continue; } if (st.isDirectory()) { const files = []; walk(p, 0, files); out.push({ dir: true, path: p, name: path.basename(p), files }); } else out.push({ dir: false, path: p }); }
    return out;
  });
  // Read a stored media file (e.g. to draw a song's waveform)
  h('media:read', async f => { try { return await fs.promises.readFile(store.p('media', path.basename(String(f)))); } catch (e) { return null; } });
  h('output:cmd', cmd => { if (uo && uo.target && cmd && cmd.action !== 'preload') uo.cmd(cmd); if (localOutputWanted()) sendOut('output:cmd', cmd); if (cmd && cmd.action !== 'preload') remote.broadcast('cmd', cmd); return true; });
  // ---- Universal output ----
  h('uo:state', () => Object.assign({}, uo.state, { receiving: uoController }));
  h('uo:hello', t => uo.hello(t));
  h('uo:connect', async t => { const r = await uo.connect(t); store.saveSettings({ uoTarget: { url: t.url, pin: t.pin || '', name: r.name } }); closeOutputIfNotWanted(); syncPreview(); return r; });
  h('uo:disconnect', () => { uo.disconnect(); store.saveSettings({ uoTarget: null }); sendOp('output:state', { open: !!(outputWin && !outputWin.isDestroyed()) }); syncPreview(); return true; });
  h('uo:list', () => uoScreens());
  h('uo:screen', (displayId, windowed) => { if (!uo.target) return false; uo.cmd({ action: 'screen', displayId, windowed: !!windowed }); return true; });
  h('uo:window', open => { if (!uo.target) return false; uo.cmd({ action: 'window', op: open ? 'open' : 'close' }); uo.state.remoteOpen = !!open; uo.publish(); return true; });
  h('uo:takeBack', () => { const by = uoController && uoController.name; uoBlocked = by || null; uoController = null; uoLive = null; remote.uoBroadcast('kicked', { name: by }); sendOp('uo:controlled', null); syncPreview(); return by || true; });
  h('uo:setAllow', async patch => {
    if (patch.allow === false) { remote.uoBroadcast('bye', { reason: 'off' }); uoController = null; sendOp('uo:controlled', null); syncPreview(); }
    store.saveSettings({ uo: Object.assign({}, store.settings.uo, patch) }); await startRemote(); publishScreen(); return Object.assign(remote.info(), { pcName: shared.pcName() }); });
  h('remote:snapshot', snap => { remoteSnapshot = snap; remote.broadcast('snapshot', { at: Date.now() }); return true; });
  h('remote:info', () => remote.info());
  h('remote:firewall', () => firewallCheck());
  h('remote:firewallFix', () => firewallFix());
  // ---- Shared workspaces ----
  h('shared:status', () => { shared.publishStatus(); return shared.status; });
  h('shared:available', () => shared.available());
  h('shared:share', (campus, pin, base) => { const r = shared.share(campus, pin, base || null); shared.start(); return r; });
  h('shared:join', (id, pin, inviteId, dir) => { const r = shared.join(id, pin, inviteId, dir); shared.start(); return r; });
  h('shared:leave', id => { shared.leave(id); shared.start(); return true; });
  h('shared:unshare', (id, mode) => { try { shared.unshare(id, mode); } catch (e) { return { __error: e.message }; } shared.start(); return true; });
  h('shared:now', () => shared.run());
  h('shared:setName', name => { store.saveSettings({ shared: Object.assign({}, store.settings.shared, { pcName: String(name || '').trim().slice(0, 40) }) }); shared.seenAt = {}; shared.kick(200); return true; });
  h('shared:chooseRoot', async () => {
    const r = await dialog.showOpenDialog(operatorWin, { title: 'Choose a folder every PC can see (OneDrive, SharePoint or a network drive)', properties: ['openDirectory', 'createDirectory'] });
    const f = r.filePaths[0]; if (!f) return null;
    const root = Shared.resolveRoot(f); fs.mkdirSync(root, { recursive: true });
    store.saveSettings({ shared: Object.assign({}, store.settings.shared, { root }) }); shared.start();
    return root;
  });
  // ---- First-run setup ----
  h('setup:info', () => {
    // Suggested Library backup folder: next to the shared folder, or in OneDrive (never next to the installer)
    const sh = (store.settings.shared || {}).root, base = Shared.cloudBases()[0];
    const suggestedBackup = null;   // Library backups stay on each PC now
    return {
      suggestedBackup,
      hostname: require('os').hostname(), pcName: (store.settings.shared || {}).pcName || '', sharedRoot: (store.settings.shared || {}).root || null,
      backupDir: libBackup.root(), localBackups: ub.dir, displays: displays(), instance: INSTANCE
    };
  });
  // Easy sharing: where could the shared folder go, is there one already, and how to share it
  h('shared:suggest', async () => {
    const found = await Shared.findRoots([]);
    return { bases: Shared.cloudBases(), found: found.map(f => Object.assign(f, Shared.kindOf(f.path), { team: (shared.team(f.path) || {}).name || null })), root: (store.settings.shared || {}).root || null };
  });
  h('shared:create', base => {
    const root = path.join(base, Shared.NEW_ROOT); fs.mkdirSync(root, { recursive: true });
    store.saveSettings({ shared: Object.assign({}, store.settings.shared, { root }) }); shared.start(); return root;
  });
  h('shared:info', () => { const root = (store.settings.shared || {}).root || null; return Object.assign({ root, exists: !!(root && fs.existsSync(root)), count: root ? shared.available().length : 0, pcName: shared.pcName(), team: (shared.team() || {}).name || null, autoAdd: (store.settings.shared || {}).autoAdd !== false }, Shared.kindOf(root, srcDir())); });
  h('shared:reveal', () => { const root = (store.settings.shared || {}).root; if (!root || !fs.existsSync(root)) return 'The shared folder can’t be found'; shell.showItemInFolder(root); return null; });
  h('shared:setRoot', p => { if (!p) { store.saveSettings({ shared: Object.assign({}, store.settings.shared, { root: null }) }); shared.start(); return null; } const root = Shared.resolveRoot(p); fs.mkdirSync(root, { recursive: true }); store.saveSettings({ shared: Object.assign({}, store.settings.shared, { root }) }); shared.start(); return root; });
  h('libbackup:setDir', p => { store.saveSettings({ libraryBackupDir: p || null }); if (p) { fs.mkdirSync(p, { recursive: true }); libBackup.run(true); } return libBackup.root(); });
  // ---- App updates from GitHub ----
  h('update:check', () => checkUpdate());
  h('update:info', () => updateInfo || null);
  h('update:now', async () => {
    await checkUpdate();
    if (!updateInfo || !updateInfo.available) return { ok: false, message: updateInfo && updateInfo.error ? 'Couldn’t check for updates: ' + updateInfo.error : 'You already have the newest version.' };
    if (!updateInfo.ready) return { ok: false, message: 'Version ' + updateInfo.version + ' is still downloading. Try again in a minute.' };
    if (!runInstaller(false)) return { ok: false, message: 'Couldn’t start the installer. Download ClearStage again from GitHub and run Install ClearStage.' };
    setTimeout(quitForUpdate, 600);
    return { ok: true, version: updateInfo.version };
  });
  h('watch:set', list => { setWatches(list || []); return true; });
  h('web:login', url => {
    const w = new BrowserWindow({ width: 1200, height: 800, title: 'Sign in — the output will use this sign-in', webPreferences: { partition: 'persist:web' } });
    w.removeMenu(); w.loadURL(url); return true;
  });
  h('spell:learn', w => { try { operatorWin.webContents.session.addWordToSpellCheckerDictionary(String(w)); return true; } catch (e) { return false; } });
  h('runsheet:parse', async input => {
    if (input && input.path) {
      const p = input.path;
      if (/\.docx$/i.test(p)) return T.parseRunSheet(T.parseDocx(fs.readFileSync(p)));
      return T.parseRunSheet(fs.readFileSync(p, 'utf8'));
    }
    return T.parseRunSheet(String(input && input.text || ''));
  });
  h('csv:parse', p => T.parseCsvList(fs.readFileSync(p, 'utf8')));
  h('song:parseText', text => importer.textToDoc(text, 'Song', store.loadAll().library, { scope: 'playlist' }, false));
  h('open:dataFolder', () => shell.openPath(store.dataDir));
  // Where each workspace is saved: shared ones in their folder in the shared folder, the rest in this PC's data folder
  // Move this PC's data folder: copy everything, check it, then switch. The old folder is kept.
  h('data:move', async dest => {
    if (!dest) return { error: 'No folder chosen' };
    const from = store.dataDir;
    const empty = d => !fs.existsSync(d) || !fs.readdirSync(d).length;
    const to = empty(dest) ? dest : path.join(dest, 'ClearStage Data');
    if (path.resolve(to) === path.resolve(from)) return { error: 'Your data is already there' };
    if (isInside(to, from)) return { error: 'Choose a folder outside the current data folder' };
    if (!empty(to)) return { error: 'There’s already a “ClearStage Data” folder there with files in it' };
    if (shared) shared.stop(); if (mirror) mirror.stop();
    try {
      await fs.promises.cp(from, to, { recursive: true, filter: s => !/\.tmp$/.test(s) });
      if (countFiles(to) < countFiles(from)) throw new Error('Not everything copied, so your data hasn’t moved');
    } catch (e) {
      log('data move', e); try { if (to !== dest) fs.rmSync(to, { recursive: true, force: true }); } catch (x) {}
      if (shared) shared.start(); if (mirror) mirror.start();
      return { error: e.message };
    }
    store.saveSettings({ dataDir: path.resolve(to) === path.resolve(path.join(store.userDataDir, 'Data')) ? null : to });
    sendOut('settings', store.settings); syncPreview();
    if (shared) shared.start(); if (mirror) mirror.start();
    sendOp('data:reload', Object.assign(store.loadAll(), { mediaBase: mediaBase(), thumbsBase: thumbsBase() }));
    return { from, to };
  });
  // Share with…: the invite link, and an email ready to send in the PC's mail app (Outlook)
  const inviteLink = ws => {
    const root = (store.settings.shared || {}).root; if (!root || !ws || !ws.id) return { error: 'Share the workspace first' };
    const d = { w: ws.id, n: String(ws.name || 'Workspace'), c: ws.color || null, f: shared.pcName(), r: root, h: require('os').homedir(), i: ws.invite || undefined, v: ws.role === 'view' ? 1 : undefined };
    return { url: INVITE_PAGE + '#d=' + Buffer.from(JSON.stringify(d)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') };
  };
  h('invite:taken', () => { pendingInvite = null; return true; });
  // Write the invite email in Outlook (HTML, with a Join button). Uses classic Outlook through PowerShell;
  // if that isn't there, falls back to a plain-text email in whatever mail app the PC uses.
  h('invite:email', async ({ to, ws, role }) => {
    let inv; try { inv = shared.addInvite(ws.id, to, role); } catch (e) { return { error: e.message }; }
    const mk = inviteLink(Object.assign({}, ws, { invite: inv.id, role: inv.role })); if (mk.error) return mk;
    const { inviteEmail } = require('./invite-email');
    const subject = 'You’re invited to “' + String(ws.name || 'Workspace') + '” on ClearStage';
    const { html, text } = inviteEmail({ name: ws.name, color: ws.color, from: shared.pcName(), url: mk.url, role: inv.role });
    if (process.platform === 'win32') {
      const dir = path.join(require('os').tmpdir(), 'ClearStage-mail'); fs.mkdirSync(dir, { recursive: true });
      const id = Date.now().toString(36), hp = path.join(dir, id + '.html'), jp = path.join(dir, id + '.json'), sp = path.join(dir, id + '.ps1');
      fs.writeFileSync(hp, html, 'utf8'); fs.writeFileSync(jp, JSON.stringify({ to, subject }), 'utf8');
      fs.writeFileSync(sp, '﻿$ErrorActionPreference = "Stop"\n$j = Get-Content -Raw -Encoding UTF8 -LiteralPath "' + jp + '" | ConvertFrom-Json\n$o = New-Object -ComObject Outlook.Application\n$m = $o.CreateItem(0)\n$m.To = $j.to\n$m.Subject = $j.subject\n$m.HTMLBody = Get-Content -Raw -Encoding UTF8 -LiteralPath "' + hp + '"\n$m.Display()\n', 'utf8');
      const ok = await new Promise(res => require('child_process').execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', sp], { windowsHide: true, timeout: 45000 }, e => res(!e)));
      setTimeout(() => { for (const f of [hp, jp, sp]) fs.rm(f, { force: true }, () => {}); }, 60000);
      if (ok) return { ok: true, outlook: true };
      log('invite email: Outlook not available, using mailto');
    }
    return shell.openExternal('mailto:' + encodeURIComponent(to || '').replace(/%40/g, '@').replace(/%2C/gi, ',').replace(/%3B/gi, ';') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text)).then(() => ({ ok: true }), e => ({ error: e.message }));
  });
  // Find the shared folder an invite points to on this PC. OneDrive paths differ between people,
  // so try the same place under this user's folders, and under shortcuts made with "Add shortcut to My files".
  const resolveInvite = (inv, picked) => {
    // The workspace's own folder (workspace.json with this id) in `d` or one of its sub-folders
    const isWs = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'workspace.json'), 'utf8')).id === inv.w; } catch (e) { return false; } };
    const inside = d => { if (isWs(d)) return d; try { for (const n of fs.readdirSync(d)) { const c = path.join(d, n); if (isWs(c)) return c; } } catch (e) {} return null; };
    const seen = new Set(), tryDir = d => { if (!d || seen.has(d)) return null; seen.add(d); return fs.existsSync(d) ? inside(d) : null; };
    if (picked) return { dir: tryDir(picked) };
    // 1) the same place as on the PC that shared it, or the same path under this user's folders
    const home = require('os').homedir(), bases = [home];
    try { for (const n of fs.readdirSync(home)) { if (n.startsWith('.') || /^(AppData|Downloads|Music|Videos|Saved Games|Searches|Links|Contacts|Favorites)$/i.test(n)) continue; const b = path.join(home, n); bases.push(b); if (!/^OneDrive/i.test(n)) try { for (const m of fs.readdirSync(b)) bases.push(path.join(b, m)); } catch (e) {} } } catch (e) {}
    let found = tryDir(inv.r);
    const rel = inv.h && inv.r && isInside(inv.r, inv.h) ? path.relative(inv.h, inv.r).split(/[\\/]/) : null;
    if (!found && rel) for (const b of bases) { for (let i = 0; i < rel.length && !found; i++) found = tryDir(path.join(b, ...rel.slice(i))); if (found) break; }
    // 2) a shortcut to just this workspace's folder ("Add shortcut to My files" in OneDrive), a couple of levels down
    if (!found) for (const b of bases.filter(x => /OneDrive/i.test(x))) {
      try { for (const n of fs.readdirSync(b)) { const c = path.join(b, n); if (isWs(c)) { found = c; break; } try { for (const m of fs.readdirSync(c)) if (isWs(path.join(c, m))) { found = path.join(c, m); break; } } catch (e) {} if (found) break; } } catch (e) {}
      if (found) break;
    }
    return { dir: found };
  };
  h('invite:resolve', (inv, picked) => resolveInvite(inv, picked));
  h('invite:decline', inv => { try { const r = resolveInvite(inv); if (r.dir && inv.i) shared.decline(inv.w, inv.i, r.dir); } catch (e) { log('decline', e); } pendingInvite = null; return true; });
  // Manage access: who can edit, who can only view, invites sent
  const tryIt = fn => { try { const r = fn(); shared.publishStatus(); return r === undefined ? { ok: true } : r; } catch (e) { return { error: e.message }; } };
  h('access:folder', id => { const d = shared.dirOf(id); if (!d) return { error: 'That shared workspace can’t be found' }; shell.showItemInFolder(d); return { dir: d, name: path.basename(d) }; });
  h('access:list', id => tryIt(() => shared.accessList(id) || { error: 'That workspace isn’t shared' }));
  h('access:setRole', (id, pc, role) => tryIt(() => shared.setRole(id, pc, role)));
  h('access:owner', (id, pc) => tryIt(() => shared.setOwner(id, pc)));
  h('access:remove', (id, pc) => tryIt(() => shared.removePc(id, pc)));
  h('access:cancelInvite', (id, inv) => tryIt(() => shared.cancelInvite(id, inv)));
  h('shared:setTeam', (on, name) => { try { shared.setTeam(on, name); shared.start(); shared.publishStatus(); return { ok: true }; } catch (e) { return { error: e.message }; } });
  h('shared:autoAdd', on => { store.saveSettings({ shared: Object.assign({}, store.settings.shared, { autoAdd: !!on }) }); shared.start(); return true; });
  // Where one workspace lives, and moving it
  h('ws:where', id => {
    const joined = shared.joined().includes(id), dir = joined ? shared.dirOf(id) : null, root = shared.root();
    return { shared: joined, dir, inRoot: !!(dir && root && path.resolve(path.dirname(dir)) === path.resolve(root)), root, team: (shared.team() || {}).name || null, dataDir: store.dataDir, role: joined ? shared.roleOf(id) : null };
  });
  h('ws:moveTo', async (id, dest) => { try { return await shared.moveWs(id, dest || null); } catch (e) { return { error: e.message }; } });
  h('shared:move', async dest => { try { return await shared.moveTo(dest); } catch (e) { return { error: e.message }; } });
  h('session:clean', () => { recovered = null; return true; });
  h('bin:put', (kind, data, label) => store.binPut(kind, data, label));
  h('bin:list', () => store.binList());
  h('bin:take', id => store.binTake(id));
  h('bin:delete', id => store.binDelete(id));
  h('bin:empty', () => store.binEmpty());
  h('delete:playlistWithDocs', (id, docs) => { store.deletePlaylist(id, docs); kick(); });
  // Clipboard: what is on it, and save a copied picture into the media store.
  h('clipboard:info', () => {
    const img = clipboard.readImage();
    return { text: clipboard.readText() || '', hasImage: !img.isEmpty() };
  });
  // Pictures from the web (dragged out of a browser, or Copy image): saved to a temporary file, then imported like any other file
  let webSwept = false;
  const sweepWeb = () => { if (webSwept) return; webSwept = true; const t = path.join(store.dataDir, 'tmp'); try { for (const n of fs.readdirSync(t)) if (/^web-(\d+)-/.test(n) && Date.now() - +n.split('-')[1] > 86400e3) fs.rmSync(path.join(t, n), { recursive: true, force: true }); } catch (e) {} };
  const webDir = () => { sweepWeb(); const d = path.join(store.dataDir, 'tmp', 'web-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)); fs.mkdirSync(d, { recursive: true }); return d; };
  const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/bmp': '.bmp', 'image/avif': '.avif', 'image/svg+xml': '.svg', 'video/mp4': '.mp4', 'video/webm': '.webm' };
  const webName = (name, type) => {
    let n = String(name || '').split(/[\\/?#]/).filter(Boolean).pop() || '';
    try { n = decodeURIComponent(n); } catch (e) {}
    n = n.replace(/[<>:"|?*\x00-\x1f]/g, '').trim();
    let ext = path.extname(n).toLowerCase(); const want = EXT[String(type || '').split(';')[0].trim()];
    if (!ext || !Object.values(EXT).includes(ext === '.jpeg' ? '.jpg' : ext)) { n = (n && !/^(images?|download|unnamed|imgres)(\.\w+)?$/i.test(n) ? n.replace(/\.[^.]*$/, '') : 'Web picture') + (want || '.jpg'); }
    else if (/^(images?|download|unnamed)\.\w+$/i.test(n)) n = 'Web picture' + ext;
    return n.slice(0, 120);
  };
  h('web:saveFile', ({ name, type, data }) => {
    if (!data || !data.length || data.length > 500e6) return null;
    const f = path.join(webDir(), webName(name, type)); fs.writeFileSync(f, Buffer.from(data)); return f;
  });
  h('web:download', async url => {
    url = String(url || '');
    if (url.startsWith('data:')) {
      const m = url.match(/^data:([^;,]+)(;base64)?,(.*)$/s); if (!m || !/^(image|video)\//.test(m[1])) return null;
      const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
      const f = path.join(webDir(), webName('', m[1])); fs.writeFileSync(f, buf); return { path: f };
    }
    if (!/^https?:\/\//i.test(url)) return null;
    const { net } = require('electron');
    const r = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' } });
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    if (!r.ok || !/^(image|video)\//.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer()); if (!buf.length) return null;
    const f = path.join(webDir(), webName(new URL(url).pathname, type)); fs.writeFileSync(f, buf); return { path: f };
  });
  h('clipboard:imageToFile', () => {
    const img = clipboard.readImage(); if (img.isEmpty()) return null;
    const f = path.join(webDir(), 'Pasted picture.png'); fs.writeFileSync(f, img.toPNG()); return f;
  });
  h('clipboard:imageToMedia', async () => {
    const img = clipboard.readImage(); if (img.isEmpty()) return null;
    const dir = path.join(store.dataDir, 'tmp'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'pasted-' + Date.now() + '.png'); fs.writeFileSync(f, img.toPNG());
    const name = await importer.copyIn(f); try { fs.unlinkSync(f); } catch (e) {}
    return name;
  });
  h('display:operator', () => { try { const b = operatorWin.getBounds(); return screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 }).id; } catch (e) { return null; } });
  h('fs:listImages', folder => {
    const ok = /\.(jpe?g|png|gif|webp|bmp|heic|avif)$/i;
    return fs.readdirSync(folder).filter(n => ok.test(n) && !n.startsWith('.')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(n => path.join(folder, n));
  });
  h('data:resetList', () => { try { return fs.readdirSync(app.getPath('userData')).filter(n => n.startsWith('Before reset ')).sort().reverse(); } catch (e) { return []; } });
  h('data:factoryReset', () => { fs.writeFileSync(RESET_MARKER(), JSON.stringify({ action: 'reset' })); closeOutput(); try { fs.unlinkSync(lockFile()); } catch (e) {} app.relaunch(); app.exit(0); });
  h('data:restoreReset', folder => { fs.writeFileSync(RESET_MARKER(), JSON.stringify({ action: 'restore', folder })); closeOutput(); try { fs.unlinkSync(lockFile()); } catch (e) {} app.relaunch(); app.exit(0); });
  h('open:userData', () => shell.openPath(app.getPath('userData')));
  // User backups + share setup
  h('ub:list', () => ({ dir: ub.dir, list: ub.list() }));
  h('ub:make', label => ub.make(label || 'manual'));
  h('ub:delete', name => ub.remove(name));
  h('ub:open', () => shell.openPath(ub.dir));
  h('ub:chooseDir', async () => { const r = await dialog.showOpenDialog(operatorWin, { title: 'Choose where backups are kept', properties: ['openDirectory', 'createDirectory'] }); const f = r.filePaths[0]; if (!f) return null; store.saveSettings({ backupDir: f }); return ub.dir; });
  // Library backups kept off this PC (in the shared ClearStage folder)
  h('libbackup:list', () => Object.assign(libBackup.status(), { list: libBackup.list() }));
  h('libbackup:now', () => libBackup.run(true));
  h('libbackup:open', () => { const d = libBackup.dir(); if (!d) return false; fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
  h('libbackup:chooseDir', async () => { const r = await dialog.showOpenDialog(operatorWin, { title: 'Choose where Library backups are kept (OneDrive is best)', properties: ['openDirectory', 'createDirectory'] }); const f = r.filePaths[0]; if (!f) return null; store.saveSettings({ libraryBackupDir: f }); libBackup.run(true); return libBackup.root(); });
  h('libbackup:restore', async file => { const r = await libBackup.restore(file); if (r.counts.items) mirror.kick(); kick(); return r; });
  h('ub:restore', name => { const folder = path.join(ub.dir, path.basename(name)); fs.writeFileSync(RESET_MARKER(), JSON.stringify({ action: 'restoreBackup', folder })); closeOutput(); try { fs.unlinkSync(lockFile()); } catch (e) {} app.relaunch(); app.exit(0); });
  h('setup:export', async parts => {
    const r = await dialog.showSaveDialog(operatorWin, { title: 'Share your setup', defaultPath: 'ClearStage setup.bpsetup', filters: [{ name: 'ClearStage setup', extensions: ['bpsetup'] }] });
    if (r.canceled || !r.filePath) return null;
    return Object.assign({ file: r.filePath }, ub.exportSetup(r.filePath, parts));
  });
  h('setup:open', async () => {
    const r = await dialog.showOpenDialog(operatorWin, { title: 'Import a setup', properties: ['openFile'], filters: [{ name: 'ClearStage setup', extensions: ['bpsetup', 'json'] }] });
    const f = r.filePaths[0]; if (!f) return null;
    return ub.readSetup(f);
  });
  h('setup:writeMedia', media => ub.writeSetupMedia(media));
  h('ui:zoom', f => { const z = Math.max(0.6, Math.min(1.6, +f || 1)); if (operatorWin) operatorWin.webContents.setZoomFactor(z); return z; });
  h('log:renderer', msg => { log('renderer', String(msg).slice(0, 2000)); return true; });

  // Output window -> operator (playback times, wheel results etc.)
  ipcMain.on('output:requestClose', () => { outputOff(); sendOp('output:state', { open: false }); });
  // Taps on a game's keys on a touch-screen output. Only key presses are accepted; focus goes straight
  // back to the control window so the PC keyboard and clickers keep working.
  ipcMain.on('output:gameInput', (e, d) => {
    if (!d || d.op !== 'key' || !d.args || typeof d.args.k !== 'string' || d.args.k.length > 8) return;
    sendOp('output:gameInput', { elId: String(d.elId), op: 'key', args: { k: d.args.k } });
    if (operatorWin && !operatorWin.isDestroyed() && outputWin && outputWin.isFocused()) setTimeout(() => { try { operatorWin.focus(); } catch (err) {} }, 60);
  });
  ipcMain.on('output:status', (e, st) => { lastOutputStatus = st; if (uoController) remote.uoBroadcast('status', st); sendOp('output:status', st); if (st && st.important) remote.broadcast('status', st); });
  ipcMain.on('output:meter', (e, lv) => sendOp('output:meter', lv));
  let lastSessionSave = 0;
  ipcMain.on('output:statusTick', (e, st) => {
    lastOutputStatus = st; if (uoController) remote.uoBroadcast('status', st); sendOp('output:status', st);
    if (Date.now() - lastSessionSave > 2000 && liveState.payload) { lastSessionSave = Date.now(); store.saveSession({ live: liveState.payload, at: Date.now(), playlistId: liveState.payload.playlistId, campus: liveState.payload.campus, status: st }); }
  });
}

// ---------- Factory reset / undo (done at start-up, before any file is open) ----------
// Nothing is ever deleted: the old data and settings are moved into a "Before reset …" folder.
const RESET_MARKER = () => path.join(app.getPath('userData'), 'reset-pending.json');
function stampNow() { const d = new Date(); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}`; }
function moveIfThere(from, to) { if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); return true; } return false; }
function handlePendingReset() {
  const ud = app.getPath('userData');
  let job; try { job = JSON.parse(fs.readFileSync(RESET_MARKER(), 'utf8')); } catch (e) { return; }
  try { fs.unlinkSync(RESET_MARKER()); } catch (e) {}
  const personal = ['Data', 'settings.json', 'session.json'];
  try {
    if (job.action === 'reset') {
      const dest = path.join(ud, 'Before reset ' + stampNow());
      for (const n of personal) moveIfThere(path.join(ud, n), path.join(dest, n));
      log('factory reset: moved data to', dest);
    } else if (job.action === 'restoreBackup' && job.folder) {
      UserBackups.restoreNow(ud, job.folder, log);
    } else if (job.action === 'restore' && job.folder) {
      const src = path.join(ud, path.basename(job.folder));
      if (!fs.existsSync(src)) return log('restore: folder missing', src);
      const aside = path.join(ud, 'Before reset ' + stampNow() + ' (fresh copy)');
      for (const n of personal) moveIfThere(path.join(ud, n), path.join(aside, n));
      for (const n of personal) moveIfThere(path.join(src, n), path.join(ud, n));
      try { fs.rmdirSync(src); } catch (e) {}
      log('restored data from', src);
    }
  } catch (e) { log('reset failed', e); }
}

// ---------- The built-in Backgrounds folder in the Library ----------
// Each bundled background becomes a normal Library item (rename it, delete it, edit it - it's yours).
// Every background is added once only (remembered in library.bgSeeded), so deleting one keeps it gone,
// and backgrounds added in a later version show up after updating. Fixed ids keep PCs from making copies.
// New backgrounds (first run, or an update that ships more) need the folder; if it was deleted, it's made again.
// The backgrounds that ship with ClearStage live in their own folder, BACKGROUNDS › STOCK.
function ensureBgFolder() {
  const lib = store.loadAll().library;
  lib.folders = lib.folders || [];
  let changed = false;
  if (!lib.folders.some(f => f.id === BG_FOLDER)) { lib.folders.push({ id: BG_FOLDER, name: require('./store').BG_NAME, builtin: true }); changed = true; }
  const stock = lib.folders.find(f => f.id === BG_STOCK);
  if (!stock) { const i = lib.folders.findIndex(f => f.id === BG_FOLDER); lib.folders.splice(i + 1, 0, { id: BG_STOCK, name: BG_STOCK_NAME, builtin: true, parentId: BG_FOLDER }); changed = true; }
  else if (stock.parentId !== BG_FOLDER && lib.folders.some(f => f.id === BG_FOLDER)) { stock.parentId = BG_FOLDER; changed = true; }
  if (stock && stock.name === 'Stock') { stock.name = BG_STOCK_NAME; changed = true; }   // was 'Stock' in 0.36
  for (const [id, name] of [[BG_PHOTOS, 'PHOTOS'], [BG_VIDEOS, 'VIDEOS']]) {
    if (!lib.folders.some(f => f.id === id)) { const at = lib.folders.findIndex(f => f.id === BG_STOCK); lib.folders.splice(at + 1, 0, { id, name, builtin: true, parentId: BG_STOCK }); changed = true; }
  }
  if (changed) store.saveLibrary(lib);
  // Once: stock backgrounds added by older versions move from BACKGROUNDS into BACKGROUNDS › STOCK › PHOTOS or VIDEOS
  if (!lib.bgStockSplit) {
    for (const f of fs.readdirSync(store.p('docs')).filter(n => n.startsWith('bg-') && n.endsWith('.json'))) {
      const d = require('./store').readJSON(store.p('docs', f), null);
      if (d && d.builtinBg && d.scope === 'library' && (d.folderId === BG_FOLDER || d.folderId === BG_STOCK)) { d.folderId = stockFolderFor(d.kind); d.modified = Date.now(); writeAtomicStore(store.p('docs', f), JSON.stringify(d)); }
    }
    const cur = store.loadAll().library; cur.bgStockMoved = true; cur.bgStockSplit = true; store.saveLibrary(cur);
  }
}
// Stock backgrounds: from this install, or downloaded again from GitHub if the install is missing them.
const STOCK_URL = 'https://raw.githubusercontent.com/JemIsaac/ClearStage/main/app/assets/backgrounds/';
async function stockFile(rel) {
  const local = path.join(APP_DIR, 'assets', 'backgrounds', rel);
  if (fs.existsSync(local)) return local;
  const cached = path.join(store.userDataDir, 'stock-backgrounds', rel);
  if (fs.existsSync(cached)) return cached;
  const res = await require('electron').net.fetch(STOCK_URL + rel.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' });
  if (!res.ok) throw new Error('Couldn’t download ' + rel + ' (' + res.status + ')');
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached + '.part', Buffer.from(await res.arrayBuffer())); fs.renameSync(cached + '.part', cached);
  return cached;
}
// Settings → Backups & data → Refresh stock backgrounds: put back any that were deleted, and fetch any
// missing video or picture files again. Your own backgrounds and any you renamed or moved are left alone.
async function refreshStock(onProgress) {
  const bgDir = path.join(APP_DIR, 'assets', 'backgrounds');
  let man = null;
  try { man = JSON.parse(fs.readFileSync(path.join(bgDir, 'manifest.json'), 'utf8')); }
  catch (e) { const r = await require('electron').net.fetch(STOCK_URL + 'manifest.json', { cache: 'no-store' }); if (!r.ok) throw new Error('Couldn’t get the list of stock backgrounds'); man = await r.json(); }
  ensureBgFolder();
  const M = require('../shared/model'), items = man.items || [];
  let added = 0, repaired = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i]; onProgress && onProgress({ i, total: items.length, name: it.title });
    const id = 'bg-' + it.id, docFile = store.p('docs', id + '.json');
    const d0 = require('./store').readJSON(docFile, null);
    try {
      if (d0 && d0.scope === 'library') {
        if (d0.file && fs.existsSync(store.p('media', d0.file))) continue;
        d0.file = await importer.copyIn(await stockFile(it.file)); d0.modified = Date.now();
        writeAtomicStore(docFile, JSON.stringify(d0)); repaired++; continue;
      }
      const file = await importer.copyIn(await stockFile(it.file));
      let thumb;
      if (it.kind === 'video' && it.thumb) { try { fs.copyFileSync(await stockFile(it.thumb), store.p('thumbs', id + '.jpg')); thumb = id + '.jpg'; } catch (e) {} }
      const d = M.newMediaDoc(file, it.title, it.kind, { scope: 'library', folderId: stockFolderFor(it.kind), scale: 'fill', loop: it.kind === 'video', end: it.kind === 'video' ? 'loop' : 'stop', volume: it.kind === 'video' ? 0 : 1, duration: it.seconds || 0 });
      d.id = id; d.builtinBg = it.id; if (thumb) d.thumb = thumb;
      d.created = d.modified = Date.now();   // newer than the deletion, so sharing brings it back everywhere too
      writeAtomicStore(docFile, JSON.stringify(d)); added++;
    } catch (e) { log('stock background', it.id, e); }
  }
  const cur = store.loadAll().library; cur.bgSeeded = [...new Set([...(cur.bgSeeded || []), ...items.map(i => i.id)])]; store.saveLibrary(cur);
  return { added, repaired, total: items.length };
}
async function seedBackgrounds() {
  await (async () => { try {
    const bgDir = path.join(APP_DIR, 'assets', 'backgrounds');
    let man = { items: [] }; try { man = JSON.parse(fs.readFileSync(path.join(bgDir, 'manifest.json'), 'utf8')); } catch (e) { return; }
    const lib = store.loadAll().library;
    const done = new Set(lib.bgSeeded || []);
    const todo = (man.items || []).filter(i => !done.has(i.id) && fs.existsSync(path.join(bgDir, i.file)));
    if (!todo.length) return;
    const M = require('../shared/model');
    ensureBgFolder();
    for (const it of todo) {
      const id = 'bg-' + it.id, docFile = store.p('docs', id + '.json');
      if (!fs.existsSync(docFile)) {
        const file = await importer.copyIn(path.join(bgDir, it.file));
        let thumb;
        if (it.kind === 'video' && it.thumb) { try { fs.copyFileSync(path.join(bgDir, it.thumb), store.p('thumbs', id + '.jpg')); thumb = id + '.jpg'; } catch (e) {} }
        const d = M.newMediaDoc(file, it.title, it.kind, { scope: 'library', folderId: stockFolderFor(it.kind), scale: 'fill', loop: it.kind === 'video', end: it.kind === 'video' ? 'loop' : 'stop', volume: it.kind === 'video' ? 0 : 1, duration: it.seconds || 0 });
        d.id = id; d.builtinBg = it.id; if (thumb) d.thumb = thumb;
        d.created = d.modified = 1;      // older than any real edit, so a change or delete on another PC always wins
        writeAtomicStore(docFile, JSON.stringify(d));
      }
      done.add(it.id);
    }
    { const cur = store.loadAll().library; cur.bgSeeded = [...done]; store.saveLibrary(cur); }   // fresh copy: keeps the folder just made
    log('backgrounds: added ' + todo.length + ' to the Library');
  } catch (e) { log('backgrounds seed', e); } })();
  // Anything extra put in assets\backgrounds (not in the manifest) is added once too, with fixed ids
  // so every PC that installs from the same folder ends up with the same items (no duplicates when shared).
  try {
    const bgDir = path.join(APP_DIR, 'assets', 'backgrounds');
    let man = { items: [] }; try { man = JSON.parse(fs.readFileSync(path.join(bgDir, 'manifest.json'), 'utf8')); } catch (e) {}
    const known = new Set((man.items || []).flatMap(i => [i.file, i.thumb]).filter(Boolean).map(f => f.replace(/\\/g, '/').toLowerCase()));
    const M = require('../shared/model');
    const extra = [];
    const walk = (dir, rel, depth) => { let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; } for (const e of ents) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) { if (depth < 4 && !(depth === 0 && e.name === 'thumbs')) walk(path.join(dir, e.name), r, depth + 1); continue; } const ext = path.extname(e.name).slice(1).toLowerCase(); const kind = M.MEDIA_EXT.video.includes(ext) ? 'video' : M.MEDIA_EXT.image.includes(ext) ? 'image' : null; if (kind && !known.has(r.toLowerCase())) extra.push({ rel: r, kind, abs: path.join(dir, e.name) }); } };
    walk(bgDir, '', 0);
    if (extra.length) {
      const lib = store.loadAll().library, done = new Set(lib.bgSeeded || []);
      let added = 0;
      for (const x of extra) {
        const key = 'x:' + x.rel.toLowerCase(); if (done.has(key)) continue;
        if (!added) ensureBgFolder();
        const id = 'bgx-' + require('crypto').createHash('sha1').update(x.rel.toLowerCase()).digest('hex').slice(0, 14), docFile = store.p('docs', id + '.json');
        if (!fs.existsSync(docFile)) {
          const file = await importer.copyIn(x.abs);
          const d = M.newMediaDoc(file, path.basename(x.rel).replace(/\.[^.]+$/, ''), x.kind, { scope: 'library', folderId: BG_FOLDER, scale: 'fill', loop: x.kind === 'video', end: x.kind === 'video' ? 'loop' : 'stop', volume: x.kind === 'video' ? 0 : 1 });
          d.id = id; d.created = d.modified = 1;
          writeAtomicStore(docFile, JSON.stringify(d)); added++;
        }
        done.add(key);
      }
      { const cur = store.loadAll().library; cur.bgSeeded = [...done]; store.saveLibrary(cur); }
      if (added) log('backgrounds: added ' + added + ' extra file(s) from assets/backgrounds');
    }
  } catch (e) { log('backgrounds seed', e); }
}

// ---------- App lifecycle ----------
app.whenReady().then(async () => {
  try { if (app.isPackaged || /Programs[\\/]ClearStage/i.test(process.cwd())) process.chdir(app.getPath('userData')); } catch (e) {}
  Menu.setApplicationMenu(null);
  handlePendingReset();
  store = new Store(app.getPath('userData'));
  ub = new UserBackups(store, app.getPath('userData'), log);
  importer = new Importer(store);
  bible = new Bible(app.getPath('userData'), () => store.settings);
  remote = new RemoteServer({
    appDir: APP_DIR,
    getMediaDir: () => store.dataDir,
    getState: () => Object.assign({}, remoteSnapshot, { live: liveState.payload, output: lastOutputStatus }),
    getStatus: () => lastOutputStatus || {},
    getPin: () => (store.settings.remote || {}).pin || '',
    getName: () => shared.pcName(),
    onCommand: cmd => { sendOp('remote:cmd', cmd); return { ok: true }; },
    getPhoneEnabled: () => !!(store.settings.remote || {}).enabled,
    getUO: () => ({ allow: !!(store.settings.uo || {}).allow, pin: (store.settings.uo || {}).pin || '', name: shared ? shared.pcName() : '', version: app.getVersion() }),
    onUO: handleUO
  });
  uo = new UniversalOutput({
    store, log, version: app.getVersion(),
    // Showing on both PCs: the controls follow this PC's own output only (two players' times would fight)
    onStatus: st => { if (store.settings.uoAlsoHere && outputWin && !outputWin.isDestroyed()) return; sendOp('output:status', st); },
    onLive: payload => sendOp('uo:mirror', payload),
    onState: st => sendOp('uo:state', Object.assign({}, st, { receiving: uoController })),
    onProgress: p => sendOp('import:progress', p.done ? { job: 'uo', done: true, message: 'Sent to ' + p.to } : { job: 'uo', label: 'Sending to ' + p.to, i: p.i, total: p.total, name: 'Pictures and videos', frac: p.frac, stage: '' })
  });
  setInterval(publishScreen, 60 * 1000); setTimeout(publishScreen, 5000);
  if (store.settings.uoTarget && store.settings.uoTarget.url) setTimeout(() => uo.connect(store.settings.uoTarget).catch(e => { log('universal output reconnect', e.message); uo.state = { connected: false, problem: e.message, name: store.settings.uoTarget.name, url: store.settings.uoTarget.url }; uo.target = Object.assign({}, store.settings.uoTarget); uo.lost(e.message); }), 1500);
  // Whenever settings change in here (shared folder, PC name, backups…), the window gets the same copy
  { const orig = store.saveSettings.bind(store); store.saveSettings = patch => { const r = orig(patch); try { sendOp('settings:changed', store.settings); } catch (e) {} return r; }; }
  shared = new Shared({ store, log, version: app.getVersion(), onApply: patch => { sendOp('shared:apply', patch); if (mirror) mirror.kick(); }, onStatus: st => sendOp('shared:status', st), onRemoved: w => sendOp('shared:removed', w) });
  mirror = new LibraryMirror({
    store, importer, log,
    onPatch: patch => sendOp('libfolder:patch', patch),
    onPdfs: list => sendOp('libfolder:pdfs', list),
    onChanged: () => shared.kick(),
    onWarn: n => sendOp('libfolder:warn', n),
    onProgress: ev => sendOp('import:progress', Object.assign({ job: 'libfolder', label: 'Adding from the Library folder' }, ev)),
    trash: p => shell.trashItem(p)
  });
  // Library backups used to go in the shared folder (or next to the installer). Each PC now keeps its
  // own with its other ClearStage data: bring this PC's backups home and tidy them out of the shared folder.
  {
    const old = store.settings.libraryBackupDir;
    if (old && /Library backups$/i.test(old) && !isInside(old, store.userDataDir)) {
      const local = path.join(store.userDataDir, 'Library backups');
      store.saveSettings({ libraryBackupDir: null });
      const pc = String((store.settings.shared || {}).pcName || require('os').hostname()).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 60) || 'This PC';
      const from = path.join(old, pc), to = path.join(local, pc);
      fs.promises.cp(from, to, { recursive: true, force: false, errorOnExist: false })
        .then(() => fs.promises.rm(from, { recursive: true, force: true }))
        .then(() => { try { if (!fs.readdirSync(old).length) fs.rmdirSync(old); } catch (e) {} log('library backups moved to', to); })
        .catch(e => log('library backups move', e));
    }
  }
  libBackup = new LibraryBackup({ store, log });
  // The old folder sync (one folder for everything) is replaced by shared workspaces.
  if ((store.settings.sync || {}).enabled) store.saveSettings({ sync: Object.assign({}, store.settings.sync, { enabled: false, retired: true }) });
  // A brand-new install starts completely fresh: nothing points at anyone's folders until the
  // first-run setup (or Settings) chooses them.
  if (store.fresh) store.saveSettings({ freshInstall: true, setupNeeded: true });
  // The test copy shows up as "<PC name> (Test)" to other PCs, so the two copies can be told apart
  if (INSTANCE && !store.settings.instanceSetup) store.saveSettings({ instanceSetup: true, remote: Object.assign({}, store.settings.remote, { port: INSTANCE.remotePort || 8766 }) });
  if (INSTANCE && !(store.settings.shared || {}).pcName) store.saveSettings({ shared: Object.assign({}, store.settings.shared, { pcName: require('os').hostname() + ' (' + INSTANCE.name.replace(/^ClearStage\s*/, '') + ')' }) });
  if (fs.existsSync(lockFile())) { recovered = store.loadSession(); log('recovering after unclean exit'); }
  fs.writeFileSync(lockFile(), String(Date.now()));

  // Webcams / capture: allow media permissions for our own windows.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write', 'local-fonts'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ['media', 'local-fonts', 'clipboard-sanitized-write', 'fullscreen'].includes(perm));
  powerSaveBlocker.start('prevent-display-sleep');

  // Keep a daily backup of all content and clear out recycle-bin items older than 30 days.
  try { store.backup(); store.binEmpty(30); } catch (e) { log('backup', e); }
  // Full user backup when something changed since the last one, then every 30 minutes while open.
  setTimeout(() => { try { ub.make('auto'); } catch (e) { log('user backup', e); } }, 8000);
  setInterval(() => { try { ub.make('auto'); } catch (e) { log('user backup', e); } }, 30 * 60 * 1000);
  // Library backup off this PC: a minute after opening, then every 30 minutes (only when something changed)
  setTimeout(() => libBackup.run(), 60 * 1000);
  setInterval(() => libBackup.run(), 30 * 60 * 1000);
  try { ensureBgFolder(); } catch (e) { log('backgrounds folder', e); }
  await seedBackgrounds();
  ipc();
  createOperator();
  // The output window opens only once a workspace is chosen (see Home.enter), so the screens stay dark at start-up.
  await startRemote();
  shared.start();
  mirror.start();
  setTimeout(checkUpdate, 5000); setInterval(checkUpdate, 20 * 60 * 1000);   // GitHub: at start-up, then every 20 minutes (so closing installs the newest)
  const onDisplays = () => { sendOp('displays', displays()); if (outputWin) { closeOutput(); createOutput(); } };
  screen.on('display-added', onDisplays);
  screen.on('display-removed', onDisplays);
});
app.on('second-instance', (e, argv) => { const inv = parseInvite(argv); if (inv) sendOp('invite', inv); if (operatorWin) { if (operatorWin.isMinimized()) operatorWin.restore(); operatorWin.focus(); } });
app.on('before-quit', () => {
  // A downloaded update installs quietly as ClearStage closes (unless turned off in Settings)
  try { if (!forceClose && updateInfo && updateInfo.ready && !updateInfo.started && store && store.settings.autoUpdate !== false) runInstaller(true); } catch (e) { log('update on close', e); } try { remote.uoBroadcast('bye', { reason: 'closed' }); if (uo && uo.target) uo.disconnect(); } catch (e) {} try { if (ub) ub.make('auto'); } catch (e) { log('user backup', e); } try { fs.unlinkSync(lockFile()); } catch (e) {} if (remote) remote.stop(); if (shared) shared.stop(); if (mirror) mirror.stop(); if (updateInfo && updateInfo.available && !updateInfo.started && (store.settings.autoUpdate !== false)) runInstaller(true); });
app.on('window-all-closed', () => app.quit());
