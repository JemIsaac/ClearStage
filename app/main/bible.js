// Bible text providers.
//  KJV  - public domain, downloaded once and kept on the PC (works offline afterwards).
//  ESV  - Crossway's free non-commercial API (needs a free key from api.esv.org).
//  NIV / NKJV / others - API.Bible (needs a free key from scripture.api.bible and the
//         translation's Bible ID). Passages are cached so a reading works offline once fetched.
//  BSB, WEB and 1000+ more - the Free Use Bible API (bible.helloao.org): openly licensed and
//         public-domain translations, no key needed. The NIV isn't one of them (it's copyrighted).
const fs = require('fs');
const path = require('path');
const https = require('https');
const R = require('../shared/bibleref');

const FREE_API = 'https://bible.helloao.org';
const FREE_BUILTIN = { BSB: { id: 'BSB', name: 'Berean Standard Bible' } };   // modern and easy to read, public domain
const KJV_URLS = [
  'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json'
];

// Web requests go through Chromium's network stack when running in Electron, so they use the
// Windows certificate store and proxy settings - school firewalls that inspect HTTPS re-sign
// traffic with their own certificate, which Node's own https rejects ("unable to get local issuer certificate").
let enet = null; try { enet = require('electron').net; } catch (e) {}
async function get(url, headers = {}) {
  if (!enet || !enet.fetch) return nodeGet(url, headers);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
  let res;
  try { res = await enet.fetch(url, { headers: Object.assign({ 'User-Agent': 'ClearStage' }, headers), signal: ctl.signal }); }
  catch (e) { throw new Error('Could not reach the Bible service. Check the internet connection. (' + (e.name === 'AbortError' ? 'it took too long to answer' : e.message) + ')'); }
  finally { clearTimeout(t); }
  const body = await res.text();
  if (res.status !== 200) throw new Error('Bible service replied ' + res.status + (res.status === 401 || res.status === 403 ? ' (check the API key in Settings)' : ''));
  return body;
}
function nodeGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: Object.assign({ 'User-Agent': 'ClearStage' }, headers) }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve(nodeGet(res.headers.location, headers)); }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) return reject(new Error('Bible service replied ' + res.statusCode + (res.statusCode === 401 || res.statusCode === 403 ? ' (check the API key in Settings)' : '')));
        resolve(body);
      });
    });
    req.on('error', e => reject(new Error('Could not reach the Bible service. Check the internet connection. (' + e.message + ')')));
    req.setTimeout(15000, () => req.destroy(new Error('it took too long to answer')));
  });
}

// API.Bible moved to rest.api.bible in 2026; keys made on the old portal still work on the old address.
const API_BASES = ['https://rest.api.bible', 'https://api.scripture.api.bible'];

class Bible {
  constructor(dir, getSettings) {
    this.dir = path.join(dir, 'bibles');
    fs.mkdirSync(this.dir, { recursive: true });
    this.getSettings = getSettings;
    this.kjv = null;
    this.cacheFile = path.join(this.dir, 'cache.json');
    try { this.cache = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch (e) { this.cache = {}; }
    try { this.migrateCache(); } catch (e) {}
  }
  saveCache() { try { fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache)); } catch (e) {} }

  translations() {
    const s = this.getSettings().bible || {};
    const list = [{ id: 'KJV', name: 'King James Version', ready: fs.existsSync(path.join(this.dir, 'kjv.json')) || !!this.kjv, needs: 'download' }];
    list.push({ id: 'ESV', name: 'English Standard Version', ready: !!s.esvKey, needs: 'ESV API key' });
    for (const id of ['NIV', 'NKJV']) list.push({ id, name: id === 'NIV' ? 'New International Version' : 'New King James Version', ready: !!(s.apiBibleKey && s.apiBibleIds && s.apiBibleIds[id]), needs: 'API.Bible key + Bible ID' });
    for (const id of Object.keys(s.apiBibleIds || {})) if (!list.some(l => l.id === id)) list.push({ id, name: id, ready: !!s.apiBibleKey, needs: 'API.Bible key' });
    for (const [code, t] of Object.entries(this.freeIds())) if (!list.some(l => l.id === code)) list.push({ id: code, name: t.name + ' (free, no key)', ready: true });
    return list;
  }
  // Free translations in use: BSB built in, plus any picked in Settings
  freeIds() { return Object.assign({}, FREE_BUILTIN, ((this.getSettings().bible || {}).freeIds) || {}); }
  // Everything the Free Use Bible API offers in English
  async freeList() {
    const body = JSON.parse(await get(FREE_API + '/api/available_translations.json'));
    return (body.translations || []).filter(t => /^(en|eng)$/i.test(t.language || '') || /^eng/i.test(t.id || ''))
      .map(t => ({ id: t.id, short: String(t.shortName || t.id).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10), name: t.englishName || t.name || t.id, license: t.licenseUrl || '', website: t.website || '' }))
      .sort((a, b) => a.short.localeCompare(b.short));
  }
  async freeBooks(id) {
    this.freeBookCache = this.freeBookCache || {};
    if (this.freeBookCache[id]) return this.freeBookCache[id];
    const body = JSON.parse(await get(FREE_API + '/api/' + encodeURIComponent(id) + '/books.json'));
    const map = {};
    for (const b of body.books || []) map[String(b.id).toUpperCase()] = b;
    return (this.freeBookCache[id] = map);
  }
  async fromFree(ref, code) {
    const t = this.freeIds()[code]; if (!t) throw new Error('Unknown translation ' + code);
    const books = await this.freeBooks(t.id);
    const book = books[ref.code];
    if (!book) throw new Error(code + ' doesn’t include ' + ref.bookName + '.');
    const out = [];
    const lastCh = ref.endChapter || ref.chapter;
    for (let ch = ref.chapter; ch <= lastCh; ch++) {
      // The chapter address comes from the book list, so it works whether the API names books by id or by name
      const tries = [];
      if (book.firstChapterApiLink) tries.push(FREE_API + String(book.firstChapterApiLink).replace(/\/\d+\.json$/, '/' + ch + '.json'));
      tries.push(FREE_API + '/api/' + encodeURIComponent(t.id) + '/' + ref.code + '/' + ch + '.json');
      let body = null, err;
      for (const u of tries) { try { body = JSON.parse(await get(u)); break; } catch (e) { err = e; } }
      if (!body) throw err || new Error('Couldn’t load ' + ref.bookName + ' ' + ch);
      const from = ch === ref.chapter ? (ref.verse || 1) : 1;
      const to = ch === lastCh && ref.endVerse ? ref.endVerse : 999;
      for (const item of (body.chapter && body.chapter.content) || []) {
        if (item.type !== 'verse' || item.number < from || item.number > to) continue;
        const text = (item.content || []).map(c => typeof c === 'string' ? c : c && typeof c.text === 'string' ? c.text : '').join(' ').replace(/\s+/g, ' ').replace(/\s+([,.;:!?’”])/g, '$1').trim();
        if (text) out.push({ ch, v: item.number, text });
      }
    }
    return out;
  }

  async loadKjv() {
    if (this.kjv) return this.kjv;
    const f = path.join(this.dir, 'kjv.json');
    if (!fs.existsSync(f)) {
      let body = null, lastErr;
      for (const u of KJV_URLS) { try { body = await get(u); break; } catch (e) { lastErr = e; } }
      if (!body) throw lastErr || new Error('KJV download failed');
      const data = JSON.parse(body.replace(/^﻿/, ''));
      const books = data.map(b => b.chapters.map(ch => ch.map(v => String(v).replace(/[{}]/g, ''))));
      if (books.length !== 66) throw new Error('Downloaded Bible looks incomplete.');
      fs.writeFileSync(f, JSON.stringify(books));
    }
    this.kjv = JSON.parse(fs.readFileSync(f, 'utf8'));
    return this.kjv;
  }
  importKjvFile(file) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    const books = Array.isArray(data[0]) ? data : data.map(b => b.chapters);
    if (books.length !== 66) throw new Error('That file doesn\'t look like a full 66-book Bible.');
    fs.writeFileSync(path.join(this.dir, 'kjv.json'), JSON.stringify(books));
    this.kjv = books;
  }

  async passage(refText, translation) {
    const ref = typeof refText === 'string' ? R.parse(refText) : refText;
    if (!ref) throw new Error('That doesn\'t look like a Bible reference.');
    const tr = translation || (this.getSettings().bible || {}).translation || 'KJV';
    const key = tr + '|' + R.label(ref);
    if (this.cache[key]) return this.cache[key];
    // Already have every verse this asks for from earlier lookups (e.g. James 2 then James 2:1-5)? No new call.
    const saved = tr !== 'KJV' && this.fromSaved(tr, ref);
    if (saved) return { reference: R.label(ref), translation: tr, verses: saved };
    const fetch = r => tr === 'KJV' ? this.fromKjv(r)
      : tr === 'ESV' ? this.fromEsv(r)
      : this.freeIds()[tr] && !((this.getSettings().bible || {}).apiBibleIds || {})[tr] ? this.fromFree(r, tr)
      : this.fromApiBible(r, tr);
    if (tr === 'KJV') {
      const verses = await fetch(ref);
      if (!verses.length) throw new Error('No verses found for ' + R.label(ref) + '.');
      return { reference: R.label(ref), translation: tr, verses };
    }
    // Ask for whole chapters, even for a verse or two: the same one call, and the rest of the chapter
    // is saved for next time. Only the verses asked for are shown.
    // Only the chapters not already saved in full
    const book = ((this.cache.__v || {})[tr] || {})[ref.code] || {};
    const missing = this.spans(ref).map(sp => sp.ch).filter(ch => !(book[ch] && book[ch].have.some(r => r[0] <= 1 && r[1] >= 999)));
    const whole = missing.length ? Object.assign({}, ref, { chapter: missing[0], endChapter: missing[missing.length - 1], verse: null, endVerse: null }) : null;
    let got = null;
    if (whole && (ref.verse || missing.length < this.spans(ref).length)) { try { const v = await fetch(whole); if (v.length) { this.remember(tr, whole, v); got = this.fromSaved(tr, ref); } } catch (e) { /* fall back to just the verses asked for */ } }
    if (!got) {
      const v = await fetch(ref);
      if (!v.length) throw new Error('No verses found for ' + R.label(ref) + '.');
      this.remember(tr, ref, v); got = this.fromSaved(tr, ref) || v;
    }
    this.saveCache();
    return { reference: R.label(ref), translation: tr, verses: got };
  }

  // ---- Saved verses: every passage looked up is kept verse by verse, so later lookups that fall
  // inside it (or across several earlier ones) are answered without asking the Bible service again.
  // this.cache.__v[translation][BOOK][chapter] = { v: { verse: text }, have: [[from, to], ...] }  (to 999 = end of chapter)
  spans(ref) {
    const out = [], last = ref.endChapter || ref.chapter;
    for (let ch = ref.chapter; ch <= last; ch++) out.push({ ch, from: ch === ref.chapter ? (ref.verse || 1) : 1, to: ch === last && ref.endVerse ? ref.endVerse : 999 });
    return out;
  }
  remember(tr, ref, verses) {
    const all = this.cache.__v || (this.cache.__v = {});
    const book = ((all[tr] || (all[tr] = {}))[ref.code]) || (all[tr][ref.code] = {});
    for (const sp of this.spans(ref)) {
      const c = book[sp.ch] || (book[sp.ch] = { v: {}, have: [] });
      for (const x of verses) if (x.ch === sp.ch && x.v >= sp.from && x.v <= sp.to) c.v[x.v] = x.text;
      c.have.push([sp.from, sp.to]);
      c.have.sort((a, b) => a[0] - b[0]);
      const merged = [];
      for (const r of c.have) { const m = merged[merged.length - 1]; if (m && r[0] <= m[1] + 1) m[1] = Math.max(m[1], r[1]); else merged.push(r.slice()); }
      c.have = merged;
    }
  }
  fromSaved(tr, ref) {
    const book = ((this.cache.__v || {})[tr] || {})[ref.code]; if (!book) return null;
    const out = [];
    for (const sp of this.spans(ref)) {
      const c = book[sp.ch];
      if (!c || !c.have.some(r => r[0] <= sp.from && r[1] >= sp.to)) return null;
      for (const v of Object.keys(c.v).map(Number).sort((a, b) => a - b)) if (v >= sp.from && v <= sp.to) out.push({ ch: sp.ch, v, text: c.v[v] });
    }
    return out.length ? out : null;
  }
  // Passages saved the old way (one entry per reference) become saved verses too
  migrateCache() {
    let n = 0;
    for (const k of Object.keys(this.cache)) {
      if (k === '__v') continue;
      const e = this.cache[k], tr = k.split('|')[0], ref = e && R.parse(e.reference || k.slice(tr.length + 1));
      if (ref && e.verses) this.remember(tr, ref, e.verses);
      delete this.cache[k]; n++;
    }
    if (n) this.saveCache();
  }

  async fromKjv(ref) {
    const bible = await this.loadKjv();
    const book = bible[ref.book];
    const out = [];
    for (let c = ref.chapter; c <= ref.endChapter; c++) {
      const ch = book[c - 1]; if (!ch) break;
      const from = c === ref.chapter && ref.verse ? ref.verse : 1;
      const to = c === ref.endChapter && ref.endVerse ? ref.endVerse : ch.length;
      for (let v = from; v <= Math.min(to, ch.length); v++) out.push({ ch: c, v, text: ch[v - 1] });
    }
    return out;
  }

  async fromEsv(ref) {
    const k = (this.getSettings().bible || {}).esvKey;
    if (!k) throw new Error('Add your free ESV API key in Settings → Bible.');
    const q = encodeURIComponent(R.label(ref).replace('–', '-'));
    const body = JSON.parse(await get('https://api.esv.org/v3/passage/text/?q=' + q + '&include-headings=false&include-footnotes=false&include-verse-numbers=true&include-short-copyright=false&include-passage-references=false&include-first-verse-numbers=true&indent-paragraphs=0&indent-poetry=false', { Authorization: 'Token ' + k }));
    return splitNumbered((body.passages || []).join(' '), ref);
  }

  // Ask API.Bible, trying the new address first and the old one if the key isn't recognised there
  async apiGet(pathAndQuery, key) {
    const bases = this.apiBase ? [this.apiBase].concat(API_BASES.filter(b => b !== this.apiBase)) : API_BASES;
    const isAuth = e => !!e && /\b40[13]\b/.test(e.message);
    let lastErr;
    for (const base of bases) {
      try { const body = await get(base + pathAndQuery, { 'api-key': key, 'Content-Type': 'text/plain' }); this.apiBase = base; return body; }
      catch (e) { if (!isAuth(lastErr)) lastErr = e; }   // a 'key not accepted' answer says more than a network error
    }
    if (isAuth(lastErr)) throw new Error('API.Bible didn’t accept that key. Check you copied all of it, and that your app on api.bible is active.');
    throw lastErr;
  }

  // Which Bibles an API.Bible key can use (so nobody has to hunt for Bible IDs)
  async listApiBibles(key) {
    key = String(key || (this.getSettings().bible || {}).apiBibleKey || '').trim();
    if (!key) throw new Error('Paste your API.Bible key first.');
    const body = JSON.parse(await this.apiGet('/v1/bibles?language=eng', key));
    return (body.data || []).map(b => ({ id: b.id, abbr: String(b.abbreviationLocal || b.abbreviation || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), name: b.nameLocal || b.name || '', description: b.descriptionLocal || b.description || '' }))
      .filter(b => b.abbr).sort((a, b) => a.abbr.localeCompare(b.abbr));
  }

  async fromApiBible(ref, tr) {
    const s = this.getSettings().bible || {};
    const id = (s.apiBibleIds || {})[tr];
    if (!s.apiBibleKey || !id) throw new Error('Add an API.Bible key and the Bible ID for ' + tr + ' in Settings → Bible.');
    const start = ref.code + '.' + ref.chapter + (ref.verse ? '.' + ref.verse : '');
    const end = ref.code + '.' + ref.endChapter + (ref.endVerse ? '.' + ref.endVerse : '');
    const pid = start === end ? start : start + '-' + end;
    const body = JSON.parse(await this.apiGet('/v1/bibles/' + encodeURIComponent(id) + '/passages/' + encodeURIComponent(pid) + '?content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false', s.apiBibleKey));
    return splitNumbered(body.data && body.data.content || '', ref);
  }
}

// "[16] For God so loved ... [17] For God sent ..." -> verses
function splitNumbered(text, ref) {
  const out = [];
  const parts = String(text).replace(/\s+/g, ' ').split(/\[(\d+)(?::(\d+))?\]/);
  let ch = ref.chapter, lastV = 0;
  for (let i = 1; i < parts.length; i += 3) {
    let v = +parts[i];
    if (parts[i + 1]) { ch = +parts[i]; v = +parts[i + 1]; }
    else if (v < lastV) ch++;
    lastV = v;
    const t = (parts[i + 2] || '').trim();
    if (t) out.push({ ch, v, text: t });
  }
  return out;
}

module.exports = { Bible, splitNumbered };
