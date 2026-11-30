// Text-based importers: SongSelect lyrics (.txt / .usr), Word documents, run sheets, CSV lists.
const { readZip } = require('./zip');
const X = require('./xml');

const SECTION_RE = /^(verse|chorus|bridge|pre[- ]?chorus|tag|intro|outro|ending|interlude|refrain|coda|misc|vamp|instrumental|turnaround|channel|break)(\s*\d+[a-z]?)?\s*:?$/i;

function splitLines(lines, perSlide) {
  const out = [];
  for (let i = 0; i < lines.length; i += perSlide) out.push(lines.slice(i, i + perSlide).join('\n'));
  return out;
}

// SongSelect "Lyrics" plain-text download.
function parseSongTxt(text, perSlide = 4) {
  const lines = String(text).replace(/^﻿/, '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s+$/, ''));
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const title = (lines[i++] || 'Untitled song').trim();
  const sections = [];
  let cur = null;
  const ccli = { title, authors: '', copyright: '', songNumber: '' };
  for (; i < lines.length; i++) {
    const l = lines[i].trim();
    const m = l.match(/^CCLI Song\s*#?\s*(\d+)/i);
    if (m) {
      ccli.songNumber = m[1];
      const rest = lines.slice(i + 1).map(s => s.trim()).filter(Boolean);
      ccli.authors = rest[0] && !rest[0].startsWith('©') ? rest[0] : '';
      ccli.copyright = (rest.find(s => s.startsWith('©')) || '').replace(/^©\s*/, '');
      break;
    }
    if (SECTION_RE.test(l)) { cur = { name: l.replace(/:$/, ''), lines: [] }; sections.push(cur); continue; }
    if (!l) { if (cur && cur.lines.length) cur.lines.push(''); continue; }
    if (!cur) { cur = { name: 'Verse', lines: [] }; sections.push(cur); }
    cur.lines.push(l);
  }
  return buildSong(title, sections, ccli, perSlide);
}

// SongSelect ".usr" file.
function parseSongUsr(text, perSlide = 4) {
  const get = k => { const m = String(text).match(new RegExp('^' + k + '=(.*)$', 'mi')); return m ? m[1].trim() : ''; };
  const title = get('Title') || 'Untitled song';
  const fields = get('Fields').split('/t');
  const words = get('Words').split('/t');
  const sections = fields.map((f, n) => ({ name: f || 'Verse', lines: (words[n] || '').split('/n').map(s => s.trim()) }));
  const num = (String(text).match(/^\[S A?(\d+)\]/mi) || [])[1] || '';
  return buildSong(title, sections, { title, authors: get('Author').replace(/\s*\|\s*/g, ', '), copyright: get('Copyright').replace(/\s*\|\s*/g, ', '), songNumber: num }, perSlide);
}

function buildSong(title, sections, ccli, perSlide) {
  // Each section splits into slides; blank lines inside a section force a slide break.
  const blocks = [];
  for (const s of sections) {
    const chunks = [];
    let buf = [];
    for (const l of s.lines) { if (!l) { if (buf.length) chunks.push(buf); buf = []; } else buf.push(l); }
    if (buf.length) chunks.push(buf);
    for (const c of chunks) for (const t of splitLines(c, perSlide)) blocks.push({ group: s.name, text: t });
  }
  // Build reflow text: the model turns this into slides + groups.
  let reflow = '', last = null;
  for (const b of blocks) { if (b.group !== last) { reflow += '[' + b.group + ']\n'; last = b.group; } reflow += b.text + '\n\n'; }
  return { title, ccli, reflow, sectionOrder: sections.map(s => s.name) };
}

function looksLikeSong(text) {
  return /CCLI Song\s*#/i.test(text) || /^\[File\][\s\S]*SongSelect/i.test(text) || (text.split('\n').filter(l => SECTION_RE.test(l.trim())).length >= 2);
}

// Word: paragraphs as plain text, with heading flags.
function parseDocx(buf) {
  const zip = readZip(buf);
  const doc = zip.text('word/document.xml');
  if (!doc) throw new Error('This Word file could not be read.');
  const tree = X.parseXML(doc);
  const paras = [];
  for (const p of X.all(tree, 'w:p')) {
    let text = '';
    const walk = n => { for (const c of n.children) { if (c.name === 'w:t') text += c.text; else if (c.name === 'w:tab') text += '\t'; else if (c.name === 'w:br') text += '\n'; else if (c.name !== 'w:p') walk(c); } };
    walk(p);
    const style = X.first(p, 'w:pStyle');
    const heading = style ? /heading|title/i.test(style.attrs['w:val'] || '') : false;
    const bold = !!X.first(X.first(p, 'w:rPr'), 'w:b');
    paras.push({ text: text.replace(/\s+$/, ''), heading, bold });
  }
  return paras;
}

// Run sheet: turn an organiser's list (email text or Word doc) into headers with notes.
// "9:05  Welcome – Principal" -> header "Welcome – Principal" (time kept in the note).
function parseRunSheet(input) {
  const paras = Array.isArray(input) ? input : String(input).replace(/\r/g, '').split('\n').map(t => ({ text: t }));
  const items = [];
  const timeRe = /^\s*(\d{1,2}[:.]\d{2}\s*(am|pm)?|\d{1,2}\s*(am|pm))\s*[-–—:]?\s*/i;
  const bulletRe = /^\s*([-•*▪◦·]|\d+[.)]|[a-z][.)])\s+/i;
  const skipRe = /^(hi|hello|dear|thanks|thank you|cheers|regards|kind regards|from:|to:|sent:|subject:|cc:)\b/i;
  for (const p of paras) {
    const raw = (p.text || '').replace(/\t+/g, '  ');
    const line = raw.trim();
    if (!line || skipRe.test(line)) continue;
    if (!items.length && /:$/.test(line) && !timeRe.test(line)) continue; // "Here is the order:"
    const isNote = /^\s{2,}/.test(raw) && items.length && !timeRe.test(line);
    const isLong = line.length > 90 && items.length;
    if (isNote || isLong || /^(note|slide|instructions?|nb)\b[:\s]/i.test(line) && items.length) {
      const last = items[items.length - 1];
      last.note = (last.note ? last.note + '\n' : '') + line.replace(bulletRe, '');
      continue;
    }
    const time = (line.match(timeRe) || [])[1] || '';
    const name = line.replace(timeRe, '').replace(bulletRe, '').trim();
    if (!name) continue;
    items.push({ name: name.length > 70 ? name.slice(0, 68) + '…' : name, note: (time ? time.trim() + ' — ' : '') + (name.length > 70 ? name : ''), time: time.trim() });
  }
  return items;
}

function parseCsvList(text) {
  const rows = String(text).replace(/^﻿/, '').replace(/\r/g, '').split('\n').filter(l => l.trim());
  const out = [];
  for (const r of rows) {
    const cells = [];
    let cur = '', q = false;
    for (const ch of r) { if (ch === '"') q = !q; else if (ch === ',' && !q) { cells.push(cur); cur = ''; } else cur += ch; }
    cells.push(cur);
    const v = cells.map(c => c.trim()).filter(Boolean).join(' ');
    if (v) out.push(v);
  }
  if (out.length > 1 && /^(name|names|entry|entries|year|group)s?$/i.test(out[0])) out.shift();
  return out;
}

module.exports = { parseSongTxt, parseSongUsr, looksLikeSong, parseDocx, parseRunSheet, parseCsvList };
