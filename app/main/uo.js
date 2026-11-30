// Universal output — the sending side. This PC's operator window drives ANOTHER PC's screens:
// everything that would go to this PC's output window is sent to that PC instead (over the school
// network, through its ClearStage on the phone-remote port). Pictures and videos it doesn't have
// yet are sent first (content-named, so each file only ever travels once).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const MEDIA_RE = /[a-f0-9]{40}\.[a-z0-9]{1,6}/g;

class UniversalOutput {
  constructor({ store, log, onStatus, onState, onProgress, onLive, version }) {
    Object.assign(this, { store, log: log || (() => {}), onStatus, onState, onProgress, onLive, version });
    this.target = null;      // { url, name, pin }
    this.queue = Promise.resolve();
    this.state = { connected: false };
    this.sse = null;
    this.lastLive = null;
  }
  // ---- small HTTP helpers ----
  req(method, url, body, headers = {}, timeout = 8000) {
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const r = http.request({ method, hostname: u.hostname, port: u.port || 80, path: u.pathname + u.search, timeout, headers: Object.assign({ 'X-From': this.myName() }, headers) }, res => {
        const chunks = []; res.on('data', c => chunks.push(c));
        res.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {} if (res.statusCode >= 400) { const e = new Error((j && j.message) || ('That PC answered ' + res.statusCode)); e.code = j && j.error; return reject(e); } resolve(j || {}); });
      });
      r.on('timeout', () => r.destroy(new Error('That PC isn’t answering')));
      r.on('error', e => reject(new Error(e.code === 'ECONNREFUSED' ? 'ClearStage isn’t open on that PC (or the phone-remote port is different)' : e.code === 'EHOSTUNREACH' || e.code === 'ETIMEDOUT' ? 'Can’t reach that PC on the network' : e.message)));
      if (body !== undefined && body !== null) { if (body.pipe) body.pipe(r); else { r.end(typeof body === 'string' ? body : JSON.stringify(body)); } } else r.end();
    });
  }
  myName() { return ((this.store.settings.shared || {}).pcName || os.hostname()).slice(0, 40); }
  base(t = this.target) { let u = String(t.url || '').trim(); if (!/^https?:\/\//.test(u)) u = 'http://' + u; if (!/:\d+/.test(u.replace(/^https?:\/\//, ''))) u = u.replace(/\/?$/, ':8765'); return u.replace(/\/+$/, ''); }
  q(t = this.target) { return t.pin ? '?pin=' + encodeURIComponent(t.pin) : ''; }

  // Check a PC before using it
  async hello(t) { const j = await this.req('GET', this.base(t) + '/uo/hello', null, {}, 4000); if (j.app !== 'ClearStage') throw new Error('That address isn’t a ClearStage PC'); return j; }

  async connect(t) {
    this.disconnect(true);
    if (!t) { this.publish(); return { ok: true }; }
    const hi = await this.hello(t);
    if (!hi.allow) throw new Error('“' + hi.name + '” doesn’t let other PCs use its screens yet. On that PC: Settings → Universal output → turn it on.');
    const tk = await this.req('POST', this.base(t) + '/uo/take' + this.q(t), { name: this.myName() });
    this.target = Object.assign({}, t, { name: hi.name });
    this.state = { connected: true, name: hi.name, url: this.base(t), at: Date.now(), remoteOpen: tk && tk.open !== undefined ? !!tk.open : true, screen: tk && tk.displays ? tk : null };
    this.listen();
    this.publish();
    if (this.lastLive) this.live(this.lastLive);
    return { ok: true, name: hi.name };
  }
  disconnect(quiet) {
    const t = this.target;
    if (this.sse) { try { this.sse.destroy(); } catch (e) {} this.sse = null; }
    clearTimeout(this.retryTimer);
    this.target = null;
    if (t && !quiet) this.req('POST', this.base(t) + '/uo/release' + this.q(t), { name: this.myName() }).catch(() => {});
    this.state = { connected: false };
    if (!quiet) this.publish();
  }
  publish() { if (this.onState) this.onState(Object.assign({}, this.state)); }
  // The other PC is gone for good (disconnected us, closed, or stopped allowing): go back to this PC's screens
  end(reason) {
    if (!this.target && !this.state.problem) return;
    const name = this.state.name || (this.target && this.target.name) || 'The other PC';
    this.disconnect(true);
    this.lostSince = 0;
    this.state = { connected: false, ended: Date.now(), name, problem: reason };
    this.publish();
  }

  // Output status coming back (video time, ended…), so the transport and auto-advance work as normal
  listen() {
    const t = this.target; if (!t) return;
    const u = new URL(this.base(t) + '/uo/events' + this.q(t));
    const r = http.get({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: { 'X-From': this.myName() } }, res => {
      if (res.statusCode !== 200) { res.resume(); return this.lost('That PC stopped allowing it'); }
      this.state.connected = true; this.state.problem = null; this.lostSince = 0; this.publish();
      let buf = '';
      res.on('data', c => {
        buf += c; let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = (block.match(/^event: (.*)$/m) || [])[1], data = (block.match(/^data: (.*)$/m) || [])[1];
          if (!ev || !data) continue;
          let d; try { d = JSON.parse(data); } catch (e) { continue; }
          if (ev === 'status' && this.onStatus) this.onStatus(d);
          if (ev === 'outstate') { this.state.remoteOpen = !!d.open; if (d.displays) this.state.screen = d; this.publish(); }
          if (ev === 'live') { this.lastLive = d; if (this.onLive) this.onLive(d); }   // the host PC changed its own screens
          if (ev === 'taken' && d.by !== this.myName()) { this.state.takenBy = d.by; this.publish(); }
          if (ev === 'kicked' && d.name === this.myName()) return this.end((this.state.name || 'The other PC') + ' disconnected you');
          if (ev === 'bye') return this.end((this.state.name || 'The other PC') + (d.reason === 'off' ? ' stopped sharing its screens' : ' closed ClearStage'));
        }
      });
      res.on('end', () => this.lost('Connection dropped'));
    });
    r.on('error', e => this.lost(e.message));
    this.sse = r;
  }
  lost(why) {
    if (!this.target) return;
    this.lostSince = this.lostSince || Date.now();
    if (Date.now() - this.lostSince > 10000) return this.end('Lost the connection to ' + (this.state.name || 'the other PC'));
    this.state.connected = false; this.state.problem = why; this.publish();
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { if (this.target) { this.req('POST', this.base() + '/uo/take' + this.q(), { name: this.myName() }).then(() => { this.listen(); if (this.lastLive) this.live(this.lastLive); }).catch(() => this.lost(why)); } }, 3000);
  }

  // ---- what to show ----
  run(fn) {
    this.queue = this.queue.then(fn).then(r => {
      if (r && r.error === 'taken') this.end(r.message);
    }).catch(e => { this.log('universal output', e); if (e.code === 'off') return this.end(e.message); this.state.problem = e.message; this.publish(); });
    return this.queue;
  }
  live(payload) {
    this.lastLive = payload;
    if (!this.target) return;
    const t = this.target;
    return this.run(async () => {
      if (this.target !== t) return;
      await this.sendMedia(t, JSON.stringify(payload));
      if (this.lastLive !== payload) return;                       // something newer came while files were sending
      const r = await this.req('POST', this.base(t) + '/uo/live' + this.q(t), { payload });
      if (r && r.error) return r;
      if (this.state.problem) { this.state.problem = null; this.publish(); }
    });
  }
  cmd(c) {
    if (!this.target) return;
    const t = this.target;
    return this.run(async () => { if (this.target === t) { if (c && c.media) await this.sendMedia(t, JSON.stringify(c)); return this.req('POST', this.base(t) + '/uo/cmd' + this.q(t), { cmd: c }); } });
  }
  async sendMedia(t, json) {
    const files = [...new Set(json.match(MEDIA_RE) || [])].filter(f => fs.existsSync(this.store.p('media', f)));
    if (!files.length) return;
    const { missing } = await this.req('POST', this.base(t) + '/uo/have' + this.q(t), { files });
    if (!missing || !missing.length) return;
    const sizes = missing.map(f => { try { return fs.statSync(this.store.p('media', f)).size; } catch (e) { return 0; } });
    const total = sizes.reduce((a, b) => a + b, 0) || 1; let sent = 0;
    for (let i = 0; i < missing.length; i++) {
      const f = missing[i], src = this.store.p('media', f);
      const stream = fs.createReadStream(src);
      stream.on('data', c => { sent += c.length; if (this.onProgress && total > 3e6) this.onProgress({ frac: sent / total, i, total: missing.length, name: f, to: t.name }); });
      await this.req('PUT', this.base(t) + '/uo/media/' + f + this.q(t), stream, { 'Content-Type': 'application/octet-stream', 'Content-Length': sizes[i] }, 10 * 60 * 1000);
    }
    if (this.onProgress && total > 3e6) this.onProgress({ done: true, to: t.name });
  }
}

module.exports = { UniversalOutput };
