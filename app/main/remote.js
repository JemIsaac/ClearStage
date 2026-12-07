// Phone / iPad remote: a tiny web server on the school network.
//   GET  /                 the remote web app
//   GET  /api/state        full snapshot (playlist, docs, live state)
//   GET  /api/status       video / song times only (polled while something plays)
//   GET  /api/events       Server-Sent Events stream of state changes
//   POST /api/cmd          { action, ... } -> forwarded to the operator window
//   GET  /media/<file>     media files (with byte-range support for video)
//
// Universal output (another ClearStage PC showing on THIS PC's screens), only when allowed:
//   GET  /uo/hello          { name, allow, needsPin, version }
//   POST /uo/live           what to show (the same message the operator sends to its own output)
//   POST /uo/cmd            play / pause / seek / game moves…
//   POST /uo/have           { files } -> { missing }   which media this PC still needs
//   PUT  /uo/media/<file>   send a media file (content-named; checked before it's kept)
//   GET  /uo/events         this PC's output status (video time, ended…) back to the controlling PC
//   POST /uo/release        the other PC stopped using these screens
// Pure Node (no Electron) so it can be tested on its own.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const MEDIA_NAME = /^[a-f0-9]{40}\.[a-z0-9]{1,6}$/;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.json': 'application/json' };

// Network addresses a phone could use, best first. Virtual adapters (Hyper-V, WSL, VPNs,
// VirtualBox/VMware, Bluetooth) and self-assigned 169.254.x addresses are left out because a
// phone can never reach them - picking one of those makes the remote "load forever".
const VIRTUAL = /vethernet|hyper-v|wsl|virtualbox|vmware|vbox|loopback|bluetooth|tailscale|zerotier|hamachi|docker|vpn|tap-|tun|npcap|pseudo/i;
function lanList() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' && a.family !== 4) continue;
    if (a.internal || a.address.startsWith('169.254.')) continue;
    if (VIRTUAL.test(name)) continue;
    const wifi = /wi-?fi|wlan|wireless/i.test(name), wired = /ethernet|^eth|^en/i.test(name);
    const rank = (wifi || wired ? 0 : 1) + (/^(10\.|192\.168\.)/.test(a.address) ? 0 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 1 : 2);
    out.push({ address: a.address, name, wifi, rank });
  }
  return out.sort((x, y) => x.rank - y.rank);
}
const lanAddresses = () => lanList().map(a => a.address);

class RemoteServer {
  constructor({ appDir, getMediaDir, getState, getStatus, onCommand, getPin, getPhoneEnabled, getUO, onUO }) {
    Object.assign(this, { appDir, getMediaDir, getState, getStatus: getStatus || (() => ({})), onCommand, getPin, getPhoneEnabled: getPhoneEnabled || (() => true), getUO: getUO || (() => ({ allow: false })), onUO: onUO || (() => ({ ok: false })) });
    this.clients = new Set();
    this.uoClients = new Set();
    this.server = null;
    this.seen = null; // last phone/iPad that reached this PC { at, ip }
  }
  start(port) {
    this.stop();
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.handle(req, res).catch(e => { try { res.writeHead(500); res.end(String(e.message)); } catch (_) {} }));
      srv.on('error', reject);
      srv.listen(port, '0.0.0.0', () => { this.server = srv; this.port = port; resolve(this.info()); });
    });
  }
  stop() { if (this.server) { for (const c of [...this.clients, ...this.uoClients]) try { c.end(); } catch (e) {} this.clients.clear(); this.uoClients.clear(); this.server.close(); this.server = null; } }
  uoBroadcast(type, data) {
    const msg = 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const c of this.uoClients) { try { c.write(msg); } catch (e) {} }
  }
  async body(req, max) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('too big'); chunks.push(c); } return Buffer.concat(chunks).toString('utf8'); }
  async handleUO(req, res, p, ip) {
    const uo = this.getUO() || {};
    const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
    if (p === '/uo/hello') return json(200, { app: 'ClearStage', name: uo.name || os.hostname(), allow: !!uo.allow, needsPin: !!uo.pin, version: uo.version || '' });
    if (!uo.allow) return json(403, { error: 'off', message: 'This PC doesn’t let other PCs use its screens. Turn it on there: Settings → Universal output.' });
    const u = new URL(req.url, 'http://x');
    if (uo.pin && (u.searchParams.get('pin') || req.headers['x-pin']) !== uo.pin) return json(401, { error: 'pin', message: 'Wrong PIN for that PC' });
    const from = String(req.headers['x-from'] || ip).slice(0, 60);
    if (p === '/uo/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 1500\n\n');
      this.uoClients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 15000);
      req.on('close', () => { clearInterval(ping); this.uoClients.delete(res); });
      return;
    }
    if (p.startsWith('/uo/media/') && req.method === 'PUT') {
      const name = path.basename(p);
      if (!MEDIA_NAME.test(name)) return json(400, { error: 'name' });
      const dir = path.join(this.getMediaDir(), 'media'), dst = path.join(dir, name);
      if (fs.existsSync(dst)) { req.resume(); return json(200, { ok: true, had: true }); }
      fs.mkdirSync(dir, { recursive: true });
      const tmp = dst + '.' + process.pid + '.part', h = crypto.createHash('sha1'), out = fs.createWriteStream(tmp);
      await new Promise((resolve, reject) => { req.on('data', c => h.update(c)); req.pipe(out); out.on('finish', resolve); out.on('error', reject); req.on('error', reject); });
      if (h.digest('hex') !== name.split('.')[0]) { try { fs.unlinkSync(tmp); } catch (e) {} return json(400, { error: 'damaged', message: 'The file arrived damaged — try again' }); }
      fs.renameSync(tmp, dst);
      return json(200, { ok: true });
    }
    if (req.method !== 'POST') return json(404, { error: 'not found' });
    let msg = {}; try { msg = JSON.parse(await this.body(req, 8e6) || '{}'); } catch (e) { return json(400, { error: 'bad' }); }
    if (p === '/uo/have') { const dir = path.join(this.getMediaDir(), 'media'); return json(200, { missing: (msg.files || []).filter(f => MEDIA_NAME.test(f) && !fs.existsSync(path.join(dir, f))) }); }
    const type = { '/uo/live': 'live', '/uo/cmd': 'cmd', '/uo/release': 'release', '/uo/take': 'take' }[p];
    if (!type) return json(404, { error: 'not found' });
    return json(200, (await this.onUO(type, msg, from)) || { ok: true });
  }
  info() { const nets = lanList(); return { nameState: this.getNameState ? this.getNameState() : '', localNames: this.server && this.getLocalNames ? this.getLocalNames() : [], running: !!this.server, port: this.port, urls: nets.map(a => 'http://' + a.address + ':' + this.port + '/'), nets: nets.map(a => ({ url: 'http://' + a.address + ':' + this.port + '/', name: a.name, wifi: a.wifi })), clients: this.clients.size, seen: this.seen }; }

  authed(req) {
    const pin = this.getPin();
    if (!pin) return true;
    const u = new URL(req.url, 'http://x');
    return u.searchParams.get('pin') === pin || req.headers['x-pin'] === pin;
  }
  broadcast(type, data) {
    const msg = 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const c of this.clients) { try { c.write(msg); } catch (e) {} }
  }

  async handle(req, res) {
    const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    if (ip && ip !== '127.0.0.1' && ip !== '::1') this.seen = { at: Date.now(), ip };
    const u = new URL(req.url, 'http://x');
    const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/uo/')) return this.handleUO(req, res, p, ip);
    // One phone link for every PC: the remote page loaded from one ClearStage PC may talk to another one
    // on the same network. Only pages from local addresses (192.168.x, 10.x, 172.16-31.x, *.local) are allowed.
    const origin = req.headers.origin;
    if (origin && /^http:\/\/(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.local|localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'x-pin, content-type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    }
    // The phone remote's pages and API only answer while the phone remote is turned on
    if (!this.getPhoneEnabled()) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('The phone remote is turned off on this PC'); }
    if (p === '/' || p === '/index.html') return this.file(res, path.join(this.appDir, 'remote', 'index.html'));
    if (p.startsWith('/remote/') || p.startsWith('/shared/') || p.startsWith('/assets/')) {
      const f = path.normalize(path.join(this.appDir, p));
      if (!f.startsWith(this.appDir)) { res.writeHead(403); return res.end(); }
      return this.file(res, f);
    }
    if (p.startsWith('/media/') || p.startsWith('/thumbs/')) {
      const base = p.startsWith('/media/') ? 'media' : 'thumbs';
      const name = path.basename(p);
      return this.file(res, path.join(this.getMediaDir(), base, name), req);
    }
    if (p === '/api/hello') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ needsPin: !!this.getPin(), ok: this.authed(req), name: this.getName ? this.getName() : '' })); }
    // Other ClearStage PCs on this network (names and addresses only), so the phone can switch PCs without typing an IP
    if (p === '/api/peers') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ self: { name: this.getName ? this.getName() : 'ClearStage PC', url: 'http://' + ((lanList()[0] || {}).address || String(req.headers.host || '').replace(/:\d+$/, '')) + ':' + this.port + '/', pin: !!this.getPin() }, peers: this.getPeers ? this.getPeers() : [], names: this.getLocalNames ? this.getLocalNames() : [] })); }
    if (!this.authed(req)) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"error":"pin"}'); }
    if (p === '/api/state') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(this.getState())); }
    // Just the video / song times (small): the remote asks for this every second while something plays
    if (p === '/api/status') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(this.getStatus())); }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 1500\n\n');
      this.clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 15000);
      req.on('close', () => { clearInterval(ping); this.clients.delete(res); });
      return;
    }
    if (p === '/api/cmd' && req.method === 'POST') {
      let body = '';
      for await (const c of req) { body += c; if (body.length > 1e6) break; }
      let cmd; try { cmd = JSON.parse(body); } catch (e) { res.writeHead(400); return res.end(); }
      const result = await this.onCommand(cmd);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(result || { ok: true }));
    }
    res.writeHead(404); res.end('Not found');
  }

  file(res, f, req) {
    fs.stat(f, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
      const type = TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream';
      const range = req && req.headers.range;
      if (range) {
        const m = range.match(/bytes=(\d*)-(\d*)/);
        let start = m && m[1] ? +m[1] : 0, end = m && m[2] ? +m[2] : st.size - 1;
        if (start >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
        end = Math.min(end, st.size - 1);
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
        return fs.createReadStream(f, { start, end }).pipe(res);
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': type.startsWith('text/') ? 'no-cache' : 'max-age=3600' });
      fs.createReadStream(f).pipe(res);
    });
  }
}

module.exports = { RemoteServer, lanAddresses, lanList };
