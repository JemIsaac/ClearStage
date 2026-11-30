// "Editable" PowerPoint import: converts a .pptx into native ClearStage slides.
// Handles positions, rotation, text (with per-run bold/italic/colour/size), shapes with fills,
// pictures, embedded video, backgrounds, layout/master placeholders and decorations, notes and transitions.
const { readZip } = require('./zip');
const X = require('./xml');
const { uid, W, H } = require('../shared/model');

const posix = {
  join(base, rel) {
    const parts = base.split('/'); parts.pop();
    for (const seg of rel.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
    return parts.join('/');
  }
};

function parsePptx(buf, saveMedia) {
  const zip = readZip(buf);
  const xml = n => { const t = zip.text(n); return t ? X.parseXML(t) : null; };
  const relsOf = part => {
    const dir = part.split('/'); const file = dir.pop();
    const r = xml(dir.join('/') + '/_rels/' + file + '.rels');
    const map = {};
    for (const rel of X.all(r, 'Relationship')) {
      map[rel.attrs.Id] = { type: rel.attrs.Type || '', target: rel.attrs.TargetMode === 'External' ? rel.attrs.Target : posix.join(part, rel.attrs.Target), external: rel.attrs.TargetMode === 'External' };
    }
    return map;
  };

  const pres = xml('ppt/presentation.xml');
  if (!pres) throw new Error('This file is not a PowerPoint (.pptx) presentation.');
  const sz = X.first(pres, 'p:sldSz');
  const cx = +(sz && sz.attrs.cx) || 12192000, cy = +(sz && sz.attrs.cy) || 6858000;
  // Fit the slide into 1920x1080 keeping aspect (4:3 decks get pillarboxed).
  const scale = Math.min(W / cx, H / cy);
  const offX = (W - cx * scale) / 2, offY = (H - cy * scale) / 2;
  const ptToPx = 12700 * scale;

  const presRels = relsOf('ppt/presentation.xml');
  const slideParts = X.all(X.first(pres, 'p:sldIdLst'), 'p:sldId').map(s => presRels[s.attrs['r:id']]).filter(Boolean).map(r => r.target);

  // Theme colours.
  const themeRel = Object.values(presRels).find(r => r.type.endsWith('/theme'));
  const scheme = {};
  const theme = themeRel ? xml(themeRel.target) : null;
  for (const c of (X.first(theme, 'a:clrScheme') || { children: [] }).children) {
    const v = X.first(c, 'a:srgbClr') || X.first(c, 'a:sysClr');
    if (v) scheme[c.name.split(':').pop()] = '#' + (v.attrs.val && v.name.endsWith('srgbClr') ? v.attrs.val : (v.attrs.lastClr || '000000'));
  }
  const alias = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' };
  const themeFonts = { major: (X.first(X.first(theme, 'a:majorFont'), 'a:latin') || { attrs: {} }).attrs.typeface, minor: (X.first(X.first(theme, 'a:minorFont'), 'a:latin') || { attrs: {} }).attrs.typeface };

  function color(node) {
    if (!node) return null;
    const s = X.kid(node, 'a:srgbClr'); if (s) return applyMods('#' + s.attrs.val, s);
    const sc = X.kid(node, 'a:schemeClr'); if (sc) { const k = alias[sc.attrs.val] || sc.attrs.val; return applyMods(scheme[k] || null, sc); }
    const sys = X.kid(node, 'a:sysClr'); if (sys) return '#' + (sys.attrs.lastClr || '000000');
    const p = X.kid(node, 'a:prstClr'); if (p) return ({ black: '#000000', white: '#ffffff', red: '#ff0000' })[p.attrs.val] || null;
    return null;
  }
  function applyMods(hex, node) {
    if (!hex) return hex;
    let [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    for (const m of node.children) {
      const v = (+m.attrs.val || 0) / 100000;
      if (m.name === 'a:lumMod') { r *= v; g *= v; b *= v; }
      if (m.name === 'a:lumOff') { r += 255 * v; g += 255 * v; b += 255 * v; }
      if (m.name === 'a:tint') { r = r + (255 - r) * (1 - v); g = g + (255 - g) * (1 - v); b = b + (255 - b) * (1 - v); }
      if (m.name === 'a:shade') { r *= v; g *= v; b *= v; }
    }
    const h = x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
    let out = '#' + h(r) + h(g) + h(b);
    const alpha = X.kid(node, 'a:alpha');
    if (alpha) out += h(255 * (+alpha.attrs.val / 100000));
    return out;
  }

  const mediaCache = {};
  function media(target) {
    if (mediaCache[target]) return mediaCache[target];
    const data = zip.read(target);
    if (!data) return null;
    const ext = target.split('.').pop().toLowerCase();
    return (mediaCache[target] = saveMedia(data, ext));
  }

  // Placeholder lookup from layout -> master.
  function phKey(sp) {
    const ph = X.first(X.kid(sp, '*:nvSpPr') || X.kid(sp, '*:nvPicPr') || sp, 'p:ph');
    if (!ph) return null;
    return { type: ph.attrs.type || 'body', idx: ph.attrs.idx };
  }
  function findPh(tree, key) {
    if (!tree || !key) return null;
    const sps = X.all(tree, 'p:sp');
    return sps.find(s => { const k = phKey(s); return k && key.idx !== undefined && k.idx === key.idx; }) ||
      sps.find(s => { const k = phKey(s); return k && k.type === key.type; }) ||
      (key.type === 'ctrTitle' ? sps.find(s => { const k = phKey(s); return k && k.type === 'title'; }) : null) ||
      (key.type === 'subTitle' ? sps.find(s => { const k = phKey(s); return k && k.type === 'body'; }) : null);
  }
  function xfrmOf(sp) {
    const x = X.first(X.kid(sp, 'p:spPr') || X.kid(sp, 'p:grpSpPr') || sp, 'a:xfrm');
    if (!x) return null;
    const off = X.kid(x, 'a:off'), ext = X.kid(x, 'a:ext');
    if (!off || !ext) return null;
    return { x: +off.attrs.x, y: +off.attrs.y, w: +ext.attrs.cx, h: +ext.attrs.cy, rot: (+x.attrs.rot || 0) / 60000, flipH: x.attrs.flipH === '1' };
  }

  function bgOf(tree, rels) {
    const bg = X.first(tree, 'p:bg');
    if (!bg) return null;
    const pr = X.kid(bg, 'p:bgPr');
    if (pr) {
      const blip = X.first(pr, 'a:blip');
      if (blip && rels[blip.attrs['r:embed']]) { const f = media(rels[blip.attrs['r:embed']].target); if (f) return { color: '#000000', media: f, kind: 'image', scale: 'fill' }; }
      const sf = X.kid(pr, 'a:solidFill'); if (sf) return { color: color(sf) || '#ffffff' };
      const gf = X.kid(pr, 'a:gradFill');
      if (gf) { const stops = X.all(gf, 'a:gs').map(g => color(g)).filter(Boolean); if (stops.length) return { color: stops[0], gradient: stops }; }
    }
    const ref = X.kid(bg, 'p:bgRef'); if (ref) { const c = color(ref); if (c) return { color: c }; }
    return null;
  }

  function lvl1(tree, kind) {
    // Default text props from master txStyles (titleStyle / bodyStyle / otherStyle) level 1.
    const st = X.first(tree, 'p:txStyles'); if (!st) return null;
    const s = X.kid(st, kind === 'title' ? 'p:titleStyle' : kind === 'body' ? 'p:bodyStyle' : 'p:otherStyle');
    return s ? X.first(s, 'a:defRPr') : null;
  }

  function textOf(sp, ctx, inherited) {
    const body = X.kid(sp, 'p:txBody'); if (!body) return null;
    const bodyPr = X.kid(body, 'a:bodyPr');
    const auto = X.first(bodyPr, 'a:normAutofit');
    const fontScale = auto && auto.attrs.fontScale ? +auto.attrs.fontScale / 100000 : 1;
    const paras = [];
    let firstRun = null, plain = [];
    for (const p of X.kids(body, 'a:p')) {
      const pPr = X.kid(p, 'a:pPr');
      const algn = (pPr && pPr.attrs.algn) || inherited.algn;
      const para = { align: ({ ctr: 'center', r: 'right', just: 'justify', l: 'left' })[algn] || null, runs: [] };
      let line = '';
      for (const r of p.children) {
        if (r.name === 'a:r' || r.name === 'a:fld') {
          const t = X.kid(r, 'a:t'); const txt = t ? t.text : '';
          const rPr = X.kid(r, 'a:rPr') || { attrs: {}, children: [] };
          const run = { t: txt };
          const szv = rPr.attrs.sz || inherited.sz; if (szv) run.size = Math.round(+szv / 100 * ptToPx * fontScale);
          if ((rPr.attrs.b || inherited.b) === '1') run.b = true;
          if ((rPr.attrs.i || inherited.i) === '1') run.i = true;
          if (rPr.attrs.u && rPr.attrs.u !== 'none') run.u = true;
          const c = color(X.kid(rPr, 'a:solidFill')) || inherited.color; if (c) run.color = c;
          const latin = X.kid(rPr, 'a:latin'); let tf = latin && latin.attrs.typeface;
          if (tf === '+mj-lt') tf = themeFonts.major; if (tf === '+mn-lt') tf = themeFonts.minor;
          if (tf || inherited.font) run.font = tf || inherited.font;
          para.runs.push(run); line += txt;
          if (!firstRun && txt.trim()) firstRun = run;
        } else if (r.name === 'a:br') { para.runs.push({ t: '\n' }); line += '\n'; }
      }
      paras.push(para); plain.push(line);
    }
    const text = plain.join('\n');
    if (!text.trim()) return null;
    const anchor = (bodyPr && bodyPr.attrs.anchor) || inherited.anchor;
    const fr = firstRun || {};
    return {
      text, rich: paras,
      style: {
        font: fr.font || inherited.font || themeFonts.minor || 'Segoe UI',
        size: fr.size || Math.round((inherited.defaultPt || 18) * ptToPx * fontScale),
        color: fr.color || inherited.color || scheme.dk1 || '#000000',
        bold: !!fr.b, italic: !!fr.i,
        align: (paras.find(p => p.align) || {}).align || (inherited.title ? 'center' : 'left'),
        valign: ({ t: 'top', ctr: 'middle', b: 'bottom' })[anchor] || (inherited.title ? 'middle' : 'top'),
        shadow: false, lineHeight: 1.1, fill: null, outline: null
      }
    };
  }

  function inheritFor(sp, layout, master) {
    const key = phKey(sp);
    const inh = { title: false };
    if (!key) { const d = lvl1(master, 'other'); if (d) inh.sz = d.attrs.sz; return inh; }
    const isTitle = key.type === 'title' || key.type === 'ctrTitle';
    inh.title = isTitle;
    const d = lvl1(master, isTitle ? 'title' : 'body');
    if (d) { inh.sz = d.attrs.sz; inh.b = d.attrs.b; const c = color(X.kid(d, 'a:solidFill')); if (c) inh.color = c; const l = X.kid(d, 'a:latin'); if (l) inh.font = l.attrs.typeface === '+mj-lt' ? themeFonts.major : l.attrs.typeface === '+mn-lt' ? themeFonts.minor : l.attrs.typeface; }
    inh.defaultPt = isTitle ? 44 : 24;
    for (const t of [master, layout]) {
      const ph = findPh(t, key); if (!ph) continue;
      const bp = X.first(ph, 'a:bodyPr'); if (bp && bp.attrs.anchor) inh.anchor = bp.attrs.anchor;
      const dr = X.first(X.first(ph, 'a:lstStyle'), 'a:defRPr'); if (dr) { if (dr.attrs.sz) inh.sz = dr.attrs.sz; const c = color(X.kid(dr, 'a:solidFill')); if (c) inh.color = c; }
      const pp = X.first(X.first(ph, 'a:lstStyle'), 'a:lvl1pPr'); if (pp && pp.attrs.algn) inh.algn = pp.attrs.algn;
    }
    return inh;
  }

  function shapes(tree, rels, ctx, includePh, xf) {
    const out = [];
    const spTree = X.first(tree, 'p:spTree'); if (!spTree) return out;
    walk(spTree, xf || (r => r));
    function walk(node, map) {
      for (const sp of node.children) {
        const name = sp.name.split(':').pop();
        if (name === 'grpSp') {
          const gx = X.first(X.kid(sp, 'p:grpSpPr'), 'a:xfrm');
          let m2 = map;
          if (gx) {
            const off = X.kid(gx, 'a:off'), ext = X.kid(gx, 'a:ext'), co = X.kid(gx, 'a:chOff'), ce = X.kid(gx, 'a:chExt');
            if (off && ext && co && ce) {
              const sx = (+ext.attrs.cx || 1) / (+ce.attrs.cx || 1), sy = (+ext.attrs.cy || 1) / (+ce.attrs.cy || 1);
              m2 = r => map({ x: +off.attrs.x + (r.x - +co.attrs.x) * sx, y: +off.attrs.y + (r.y - +co.attrs.y) * sy, w: r.w * sx, h: r.h * sy, rot: r.rot });
            }
          }
          walk(sp, m2); continue;
        }
        if (name !== 'sp' && name !== 'pic' && name !== 'graphicFrame' && name !== 'cxnSp') continue;
        const key = phKey(sp);
        if (key && !includePh) continue;
        let r = xfrmOf(sp);
        if (!r && name === 'graphicFrame') { const x = X.kid(sp, 'p:xfrm'); if (x) { const o = X.kid(x, 'a:off'), e = X.kid(x, 'a:ext'); if (o && e) r = { x: +o.attrs.x, y: +o.attrs.y, w: +e.attrs.cx, h: +e.attrs.cy, rot: 0 }; } }
        if (!r && key) { const p = findPh(ctx.layout, key) || findPh(ctx.master, key); if (p) r = xfrmOf(p); }
        if (!r) continue;
        r = map(r);
        const box = { id: uid('e'), x: Math.round(offX + r.x * scale), y: Math.round(offY + r.y * scale), w: Math.max(1, Math.round(r.w * scale)), h: Math.max(1, Math.round(r.h * scale)), rotation: r.rot || 0 };

        if (name === 'pic') {
          const blip = X.first(sp, 'a:blip');
          const nv = X.first(sp, 'p:nvPr');
          const vid = X.first(nv, 'p14:media') || X.first(nv, 'a:videoFile');
          if (vid) {
            const rel = rels[vid.attrs['r:embed'] || vid.attrs['r:link']];
            if (rel && !rel.external) { const f = media(rel.target); if (f) { out.push(Object.assign(box, { kind: 'video', src: f, fit: 'fill', loop: false, muted: false })); continue; } }
          }
          if (blip && rels[blip.attrs['r:embed']]) {
            const f = media(rels[blip.attrs['r:embed']].target);
            if (f) out.push(Object.assign(box, { kind: 'image', src: f, fit: 'stretch' }));
          }
          continue;
        }
        if (name === 'graphicFrame') {
          // Tables / charts: bring across table text as a simple text box.
          const rows = X.all(sp, 'a:tr').map(tr => X.all(tr, 'a:tc').map(tc => X.all(tc, 'a:t').map(t => t.text).join(' ')).join('   |   '));
          if (rows.length) out.push(Object.assign(box, { kind: 'text', text: rows.join('\n'), style: { font: themeFonts.minor || 'Segoe UI', size: Math.round(16 * ptToPx), color: scheme.dk1 || '#000', bold: false, italic: false, align: 'left', valign: 'top', shadow: false, lineHeight: 1.2 } }));
          continue;
        }
        const spPr = X.kid(sp, 'p:spPr');
        let fill = null;
        if (spPr) {
          const sf = X.kid(spPr, 'a:solidFill'); if (sf) fill = color(sf);
          const blip = X.first(X.kid(spPr, 'a:blipFill'), 'a:blip');
          if (blip && rels[blip.attrs['r:embed']]) { const f = media(rels[blip.attrs['r:embed']].target); if (f) out.push(Object.assign({}, box, { id: uid('e'), kind: 'image', src: f, fit: 'fill' })); }
        } else {
          const style = X.kid(sp, 'p:style'); if (style) { const fr = X.kid(style, 'a:fillRef'); if (fr && fr.attrs.idx !== '0') fill = color(fr); }
        }
        const ln = spPr && X.kid(spPr, 'a:ln');
        let stroke = null;
        if (ln && !X.kid(ln, 'a:noFill')) { const c = color(X.kid(ln, 'a:solidFill')); if (c) stroke = { color: c, width: Math.max(1, Math.round((+ln.attrs.w || 12700) * scale)) }; }
        const geom = X.first(spPr, 'a:prstGeom');
        const shapeType = geom ? geom.attrs.prst : 'rect';
        const txt = textOf(sp, ctx, inheritFor(sp, ctx.layout, ctx.master));
        if (name === 'cxnSp' || (shapeType === 'line')) { if (stroke) out.push(Object.assign(box, { kind: 'shape', shape: 'line', fill: null, stroke })); continue; }
        if (txt) {
          const el = Object.assign(box, { kind: 'text', text: txt.text, rich: txt.rich, style: txt.style });
          if (fill) el.style.fill = fill;
          if (shapeType === 'roundRect') el.style.radius = Math.round(Math.min(box.w, box.h) * 0.16);
          if (shapeType === 'ellipse') el.style.radius = 9999;
          if (stroke) el.style.outlineBox = stroke;
          out.push(el);
        } else if (fill || stroke) {
          out.push(Object.assign(box, { kind: 'shape', shape: shapeType === 'ellipse' ? 'ellipse' : shapeType === 'roundRect' ? 'roundRect' : 'rect', fill, stroke, radius: shapeType === 'roundRect' ? Math.round(Math.min(box.w, box.h) * 0.16) : 0 }));
        }
      }
    }
    return out;
  }

  const slides = [];
  for (const part of slideParts) {
    const tree = xml(part); if (!tree) continue;
    const sld = X.kid(tree, 'p:sld');
    if (sld && sld.attrs.show === '0') continue; // hidden slide
    const rels = relsOf(part);
    const layoutRel = Object.values(rels).find(r => r.type.endsWith('/slideLayout'));
    const layoutPart = layoutRel && layoutRel.target;
    const layout = layoutPart ? xml(layoutPart) : null;
    const layoutRels = layoutPart ? relsOf(layoutPart) : {};
    const masterRel = Object.values(layoutRels).find(r => r.type.endsWith('/slideMaster'));
    const master = masterRel ? xml(masterRel.target) : null;
    const masterRels = masterRel ? relsOf(masterRel.target) : {};
    const ctx = { layout, master };

    const background = bgOf(tree, rels) || bgOf(layout, layoutRels) || bgOf(master, masterRels) || { color: scheme.lt1 || '#ffffff' };
    const elements = [];
    const showMaster = !(sld && sld.attrs.showMasterSp === '0');
    const layoutShowMaster = !(layout && X.kid(layout, 'p:sldLayout') && X.kid(layout, 'p:sldLayout').attrs.showMasterSp === '0');
    if (showMaster && layoutShowMaster && master) elements.push(...shapes(master, masterRels, ctx, false));
    if (showMaster && layout) elements.push(...shapes(layout, layoutRels, ctx, false));
    elements.push(...shapes(tree, rels, ctx, true));

    let notes = '';
    const notesRel = Object.values(rels).find(r => r.type.endsWith('/notesSlide'));
    if (notesRel) {
      const nt = xml(notesRel.target);
      const body = X.all(nt, 'p:sp').find(s => { const k = phKey(s); return k && k.type === 'body'; });
      if (body) notes = X.kids(X.kid(body, 'p:txBody'), 'a:p').map(p => X.all(p, 'a:t').map(t => t.text).join('')).join('\n').trim();
    }
    const tr = X.first(tree, 'p:transition');
    slides.push({ id: uid('s'), background, elements, notes, groupId: null, autoAdvance: tr && tr.attrs.advTm ? +tr.attrs.advTm / 1000 : 0, transition: tr ? 'dissolve' : null });
  }
  if (offX > 1 || offY > 1) for (const s of slides) s.letterbox = true;
  return { slides, aspect: cx / cy };
}

module.exports = { parsePptx };
