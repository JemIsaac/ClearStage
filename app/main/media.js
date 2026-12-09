// Importing: every file is COPIED into the data folder (named by content hash, so the
// same file dropped twice is stored once). Nothing ever links to an outside path.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const M = require('../shared/model');
const { parsePptx } = require('./pptx');
const office = require('./office');
const T = require('./importers');

// ---- Claude artifact downloads ----
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
// A React component (.jsx / .tsx) as a full-screen page. Libraries load from the internet the first time it shows.
function reactPage(src, name) {
  const map = { imports: { react: 'https://esm.sh/react@18', 'react/': 'https://esm.sh/react@18/', 'react-dom': 'https://esm.sh/react-dom@18', 'react-dom/client': 'https://esm.sh/react-dom@18/client',
    'lucide-react': 'https://esm.sh/lucide-react?external=react', recharts: 'https://esm.sh/recharts?external=react,react-dom', lodash: 'https://esm.sh/lodash', d3: 'https://esm.sh/d3', 'framer-motion': 'https://esm.sh/framer-motion?external=react,react-dom', mathjs: 'https://esm.sh/mathjs', papaparse: 'https://esm.sh/papaparse', three: 'https://esm.sh/three' } };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(name)}</title>
<script src="https://cdn.tailwindcss.com"></script>
<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
<script type="importmap">${JSON.stringify(map)}</script>
<style>html,body{margin:0;min-height:100%}#err{font:16px system-ui;color:#b00;padding:24px;white-space:pre-wrap}</style></head>
<body><div id="root"></div><div id="err"></div>
<script type="text/plain" id="src">${esc(src)}</script>
<script type="module">
const src = document.getElementById('src').textContent;
try {
  const code = Babel.transform(src, { filename: 'a.tsx', presets: [['react', { runtime: 'automatic' }], 'typescript'] }).code;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const mod = await import(url);
  const React = await import('react'); const { createRoot } = await import('react-dom/client');
  const App = mod.default || Object.values(mod).find(v => typeof v === 'function');
  createRoot(document.getElementById('root')).render(React.createElement(App));
} catch (e) { document.getElementById('err').textContent = 'This page needs the internet the first time it shows.\n\n' + e.message; }
</script></body></html>`;
}
function mermaidPage(src, name) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(name)}</title>
<style>html,body{margin:0;height:100%;background:#fff}body{display:flex;align-items:center;justify-content:center}.mermaid{width:92vw;height:88vh;display:flex;align-items:center;justify-content:center}.mermaid svg{max-width:100%!important;max-height:100%!important;height:auto}</style></head>
<body><pre class="mermaid">${esc(src)}</pre>
<script type="module">import mermaid from 'https://esm.sh/mermaid@11'; mermaid.initialize({ startOnLoad: true, theme: 'default' });</script></body></html>`;
}
// Markdown to plain slide text: headings and paragraphs become blocks, formatting is dropped.
function markdownToText(md) {
  return String(md).replace(/\r/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6})\s+(.*)$/gm, '\n$2\n')
    .replace(/^\s*([-*_]\s*){3,}$/gm, '\n')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2').replace(/(\*|_)(.*?)\1/g, '$2').replace(/`([^`]*)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n').trim();
}

function hashFile(file, onBytes) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1'); let n = 0;
    fs.createReadStream(file).on('data', d => { h.update(d); if (onBytes) { n += d.length; onBytes(n); } }).on('end', () => resolve(h.digest('hex').slice(0, 20))).on('error', reject);
  });
}

class Importer {
  constructor(store) { this.store = store; }

  // onFrac(0..1) reports progress for big files (reading for the fingerprint is the first half, copying the second).
  async copyIn(file, onFrac) {
    const ext = path.extname(file).slice(1).toLowerCase() || 'bin';
    let size = 0; try { size = fs.statSync(file).size; } catch (e) {}
    const big = onFrac && size > 20 * 1024 * 1024;
    const name = (await hashFile(file, big ? n => onFrac(0.5 * n / size) : null)) + '.' + ext;
    const dest = this.store.p('media', name);
    if (!fs.existsSync(dest)) {
      const tmp = dest + '.part';
      if (big) {
        await new Promise((res, rej) => {
          let n = 0; const r = fs.createReadStream(file), w = fs.createWriteStream(tmp);
          r.on('data', d => { n += d.length; onFrac(0.5 + 0.5 * n / size); });
          r.on('error', rej); w.on('error', rej); w.on('finish', res); r.pipe(w);
        });
      } else await fs.promises.copyFile(file, tmp);
      fs.renameSync(tmp, dest);
    }
    return name;
  }
  saveBuffer(buf, ext) {
    const name = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20) + '.' + (ext || 'bin');
    const dest = this.store.p('media', name);
    if (!fs.existsSync(dest)) fs.writeFileSync(dest, buf);
    return name;
  }

  theme(lib, which) {
    const id = lib[which] || lib.defaultThemeId;
    return lib.themes.find(t => t.id === id) || lib.themes[0];
  }

  // Returns { docs: [...], pdfs: [paths needing renderer-side rendering], errors: [...] }
  // onProgress({ i, total, name, frac, stage }) is called as each file goes (for the progress bar).
  async importFiles(paths, opts = {}, onProgress) {
    const lib = opts.library;
    let last = 0;
    const report = (i, frac, stage) => { if (!onProgress) return; const now = Date.now(); if (frac > 0 && frac < 1 && now - last < 120) return; last = now; onProgress({ i, total: paths.length, name: path.basename(paths[i]), frac: Math.max(0, Math.min(1, frac)), stage: stage || '' }); };
    const docs = [], pdfs = [], errors = [];
    const scope = opts.scope || 'playlist';
    const base = { scope, folderId: opts.folderId || null };
    for (let i = 0; i < paths.length; i++) {
      const file = paths[i];
      const name = path.basename(file).replace(/\.[^.]+$/, '');
      const kind = M.kindOf(file);
      report(i, 0, kind === 'pdf' ? 'Reading' : kind === 'video' ? 'Copying video' : kind === 'powerpoint' ? 'Opening PowerPoint' : 'Adding');
      try {
        if (kind === 'image' || kind === 'video' || kind === 'audio') {
          const f = await this.copyIn(file, fr => report(i, fr, kind === 'video' ? 'Copying video' : 'Copying'));
          const d = opts.defaults || {};
          docs.push(M.newMediaDoc(f, name, kind, Object.assign({}, base, {
            loop: kind === 'video' ? !!d.videoLoop : false,
            scale: d.scale || 'fit', seconds: kind === 'image' ? (d.imageSeconds || 0) : 0,
            end: kind === 'audio' ? (d.audioEnd || 'stop') : 'stop', sourcePath: opts.keepSource ? file : undefined
          })));
        } else if (kind === 'powerpoint') {
          docs.push(await this.importPowerPoint(file, name, opts.pptxMode || 'exact', base, (fr, st) => report(i, fr, st)));
        } else if (kind === 'pdf') {
          pdfs.push({ path: file, name });
        } else if (kind === 'word') {
          if (file.toLowerCase().endsWith('.doc')) throw new Error('Old .doc files are not supported. Open it in Word and save as .docx.');
          const paras = T.parseDocx(fs.readFileSync(file));
          const doc = M.newPresentation(name, base);
          const theme = this.theme(lib, 'defaultThemeId');
          M.reflowToSlides(doc, paras.map(p => p.text).filter(t => t.trim()).join('\n\n'), theme);
          doc.themeId = theme.id;
          doc.sourceKind = 'word';
          docs.push(doc);
        } else if (kind === 'text') {
          const text = fs.readFileSync(file, 'utf8');
          docs.push(this.textToDoc(text, name, lib, base, file.toLowerCase().endsWith('.usr')));
        } else if (kind === 'csv') {
          const entries = T.parseCsvList(fs.readFileSync(file, 'utf8'));
          docs.push(Object.assign(M.newWheel(name, entries), base));
        } else if (kind === 'html' || kind === 'react' || kind === 'mermaid') {
          const src = fs.readFileSync(file, 'utf8');
          const html = kind === 'html' ? src : kind === 'react' ? reactPage(src, name) : mermaidPage(src, name);
          const tmp = path.join(require('os').tmpdir(), 'cs-' + crypto.randomBytes(6).toString('hex') + '.html');
          fs.writeFileSync(tmp, html);
          const f = await this.copyIn(tmp); try { fs.unlinkSync(tmp); } catch (e) {}
          const doc = M.newPresentation(name, Object.assign({ subtype: 'web' }, base));
          doc.slides.push({ id: M.uid('s'), background: { color: '#ffffff' }, notes: '', elements: [{ id: M.uid('e'), kind: 'web', x: 0, y: 0, w: 1920, h: 1080, file: f, title: name, zoom: 1, refresh: 0, muted: false }] });
          doc.sourceKind = kind;
          docs.push(doc);
        } else if (kind === 'markdown') {
          docs.push(this.textToDoc(markdownToText(fs.readFileSync(file, 'utf8')), name, lib, Object.assign({}, base), false));
        } else if (kind === 'keynote') {
          throw new Error('Keynote files can\'t be opened on Windows. In Keynote choose File → Export To → PowerPoint (or PDF), then drop that file in.');
        } else {
          throw new Error('This file type isn\'t supported yet.');
        }
      } catch (e) {
        errors.push({ file: path.basename(file), message: e.message });
      }
      report(i, 1);
    }
    return { docs, pdfs, errors };
  }

  textToDoc(text, name, lib, base, isUsr) {
    if (isUsr || T.looksLikeSong(text)) {
      const lines = ((this.store.settings || {}).bible || {}).linesPerSlide || 4;
      const song = isUsr ? T.parseSongUsr(text, lines) : T.parseSongTxt(text, lines);
      const doc = M.newPresentation(song.title || name, Object.assign({ isSong: true, ccli: song.ccli }, base));
      const theme = this.theme(lib, 'songThemeId');
      M.reflowToSlides(doc, song.reflow, theme);
      doc.themeId = theme.id;
      return doc;
    }
    const doc = M.newPresentation(name, base);
    const theme = this.theme(lib, 'defaultThemeId');
    M.reflowToSlides(doc, text, theme);
    doc.themeId = theme.id;
    return doc;
  }

  async importPowerPoint(file, name, mode, base, onFrac) {
    const prog = onFrac || (() => {});
    let src = file;
    const ext = path.extname(file).toLowerCase();
    if (mode === 'exact') {
      prog(0.02, 'Opening in PowerPoint');
      const res = await office.exportSlides(file, this.store.p('tmp'), (done, total) => prog(0.05 + 0.8 * (total ? done / total : 0), total ? 'Slide ' + Math.min(done + 1, total) + ' of ' + total : 'Opening in PowerPoint'));
      const doc = M.newPresentation(name, Object.assign({ sourceKind: 'powerpoint', importMode: 'exact', sourceFile: await this.copyIn(file) }, base));
      let k = 0;
      for (const s of res.slides) {
        prog(0.85 + 0.15 * (k++ / res.slides.length), 'Saving slides');
        if (s.hidden) continue;
        const img = await this.copyIn(s.file);
        doc.slides.push({
          id: M.uid('s'), background: { color: '#000000' }, notes: s.notes || '', groupId: null,
          autoAdvance: +s.advance || 0, transition: +s.transition ? 'dissolve' : null, hasAnimations: +s.animations > 0,
          elements: [{ id: M.uid('e'), kind: 'image', x: 0, y: 0, w: M.W, h: M.H, src: img, fit: 'fit', locked: true }]
        });
      }
      fs.rmSync(res.dir, { recursive: true, force: true });
      return doc;
    }
    if (ext === '.ppt' || ext === '.pps') { prog(0.1, 'Converting old PowerPoint'); src = await office.convertToPptx(file, this.store.p('tmp')); }
    prog(0.5, 'Reading slides');
    const parsed = parsePptx(fs.readFileSync(src), (buf, e) => this.saveBuffer(buf, e));
    const doc = M.newPresentation(name, Object.assign({ sourceKind: 'powerpoint', importMode: 'editable', sourceFile: await this.copyIn(file) }, base));
    doc.slides = parsed.slides;
    return doc;
  }

  // Re-import a PowerPoint item in the other mode (keeps the same doc id).
  async reimport(doc, mode, onFrac) {
    if (!doc.sourceFile) throw new Error('The original file for this item is not available.');
    const src = this.store.p('media', doc.sourceFile);
    const fresh = await this.importPowerPoint(src, doc.name, mode, { scope: doc.scope, folderId: doc.folderId }, onFrac);
    return Object.assign({}, doc, { slides: fresh.slides, importMode: mode });
  }

  savePngData(dataUrl) {
    const b64 = String(dataUrl).split(',')[1] || '';
    return this.saveBuffer(Buffer.from(b64, 'base64'), 'png');
  }
}

module.exports = { Importer, hashFile };
