// Finding ClearStage PCs on the school network, so a phone doesn't need an IP address.
//
// 1. Every PC with the phone remote on says "I'm here" on the local network every few seconds
//    (UDP broadcast, port 8766) and listens for the others. The phone remote asks its PC for that
//    list (/api/peers) and can jump straight to any of them.
// 2. Each PC also answers the name "clearstage.local" (and "clearstage-<pc name>.local") the way
//    printers and AirPlay speakers do (mDNS), so a phone can open http://clearstage.local:8765.
//    iPhones and iPads understand .local names; most Android phones do too (Android 12 and later).
// Pure Node, no Electron. Everything is best-effort: if a port is blocked, the remote still works by IP.
const dgram = require('dgram');
const os = require('os');

const PORT = 8766;
const MDNS = { addr: '224.0.0.251', port: 5353 };
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'pc';

function broadcastAddrs(list) {
  const out = new Set(['255.255.255.255']);
  for (const a of list) {
    const ifc = Object.values(os.networkInterfaces()).flat().find(x => x && x.address === a.address);
    if (!ifc || !ifc.netmask) continue;
    const ip = a.address.split('.').map(Number), m = ifc.netmask.split('.').map(Number);
    out.add(ip.map((b, i) => (b & m[i]) | (~m[i] & 255)).join('.'));
  }
  return [...out];
}

// ---- tiny DNS helpers (just enough to answer an A question) ----
function readName(buf, off) {
  const labels = []; let jumped = false, end = off, guard = 0;
  while (guard++ < 64) {
    const len = buf[off]; if (len === undefined) return null;
    if (len === 0) { if (!jumped) end = off + 1; break; }
    if ((len & 0xc0) === 0xc0) { if (!jumped) end = off + 2; off = ((len & 0x3f) << 8) | buf[off + 1]; jumped = true; continue; }
    labels.push(buf.toString('utf8', off + 1, off + 1 + len)); off += 1 + len;
  }
  return { name: labels.join('.').toLowerCase(), end };
}
function encName(name) { const parts = name.split('.').filter(Boolean); return Buffer.concat([...parts.map(p => { const b = Buffer.from(p); return Buffer.concat([Buffer.from([b.length]), b]); }), Buffer.from([0])]); }
function answerA(name, ip, id) {
  const head = Buffer.alloc(12); head.writeUInt16BE(id || 0, 0); head.writeUInt16BE(0x8400, 2); head.writeUInt16BE(0, 4); head.writeUInt16BE(1, 6);
  const rr = Buffer.alloc(10); rr.writeUInt16BE(1, 0); rr.writeUInt16BE(0x8001, 2); rr.writeUInt32BE(120, 4); rr.writeUInt16BE(4, 8);
  return Buffer.concat([head, encName(name), rr, Buffer.from(ip.split('.').map(Number))]);
}

class Discovery {
  constructor({ lanList, getInfo, log }) {
    this.lanList = lanList; this.getInfo = getInfo; this.log = log || (() => {});
    this.peers = new Map(); this.udp = null; this.mdns = null; this.timer = null;
    this.id = Math.random().toString(36).slice(2, 10);
  }
  names() { const i = this.getInfo(); return ['clearstage.local', 'clearstage-' + slug(i.name) + '.local']; }
  start() {
    if (this.udp) return;
    try {
      const u = this.udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      u.on('error', e => { this.log('discovery udp', e.message); try { u.close(); } catch (x) {} this.udp = null; });
      u.on('message', (msg, rinfo) => {
        let m; try { m = JSON.parse(msg.toString('utf8')); } catch (e) { return; }
        if (!m || m.app !== 'ClearStage' || m.id === this.id) return;
        if (m.ask) this.say();                                  // someone just started: answer straight away
        if (!m.port) return;
        this.peers.set(m.id, { id: m.id, name: String(m.name || 'ClearStage PC').slice(0, 60), port: +m.port, ip: rinfo.address, ips: (m.ips || []).slice(0, 6), version: String(m.version || ''), pin: !!m.pin, seen: Date.now() });
      });
      u.bind(PORT, () => { try { u.setBroadcast(true); } catch (e) {} this.say(true); });
      this.timer = setInterval(() => this.say(), 5000);
    } catch (e) { this.log('discovery', e.message); }
    this.startMdns();
  }
  say(ask) {
    if (!this.udp) return;
    const i = this.getInfo(); if (!i.port) return;
    const list = this.lanList();
    const msg = Buffer.from(JSON.stringify({ app: 'ClearStage', id: this.id, name: i.name, port: i.port, ips: list.map(a => a.address), version: i.version, pin: !!i.pin, ask: !!ask }));
    for (const b of broadcastAddrs(list)) this.udp.send(msg, PORT, b, () => {});
  }
  startMdns() {
    if (this.mdns) return;
    try {
      const s = this.mdns = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.on('error', e => { this.log('mdns', e.message); this.mdnsState = 'error: ' + e.message; try { s.close(); } catch (x) {} this.mdns = null; });
      s.on('message', (msg, rinfo) => {
        if (msg.length < 12 || (msg.readUInt16BE(2) & 0x8000)) return;   // questions only
        const qd = msg.readUInt16BE(4); let off = 12; const mine = this.names();
        for (let q = 0; q < qd; q++) {
          const n = readName(msg, off); if (!n) return; off = n.end;
          const type = msg.readUInt16BE(off), cls = msg.readUInt16BE(off + 2); off += 4;
          if ((type === 1 || type === 255) && mine.includes(n.name)) {
            // Answer with the address on the same network as whoever asked
            const list = this.lanList(); if (!list.length) return;
            const same = list.find(a => a.address.split('.').slice(0, 3).join('.') === rinfo.address.split('.').slice(0, 3).join('.')) || list[0];
            const pkt = answerA(n.name, same.address, rinfo.port !== MDNS.port ? msg.readUInt16BE(0) : 0);
            const unicast = (cls & 0x8000) || rinfo.port !== MDNS.port;
            s.send(pkt, unicast ? rinfo.port : MDNS.port, unicast ? rinfo.address : MDNS.addr, () => {});
          }
        }
      });
      s.bind(MDNS.port, () => {
        let joined = 0; for (const a of this.lanList()) { try { s.addMembership(MDNS.addr, a.address); joined++; } catch (e) { this.log('mdns join', a.address, e.message); } }
        this.mdnsState = joined ? 'on' : 'error: could not join the network';
        try { s.setMulticastTTL(255); } catch (e) {}
      });
    } catch (e) { this.log('mdns', e.message); }
  }
  list() {
    const now = Date.now();
    for (const [k, p] of this.peers) if (now - p.seen > 20000) this.peers.delete(k);
    return [...this.peers.values()].map(p => ({ name: p.name, url: 'http://' + p.ip + ':' + p.port + '/', version: p.version, pin: p.pin })).sort((a, b) => a.name.localeCompare(b.name));
  }
  stop() {
    clearInterval(this.timer); this.timer = null;
    for (const s of [this.udp, this.mdns]) { try { s && s.close(); } catch (e) {} }
    this.udp = this.mdns = null; this.peers.clear();
  }
}

module.exports = { Discovery, slug };
