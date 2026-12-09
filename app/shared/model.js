// Data model shared by the main process, operator, output and phone remote.
// Every slide is 1920x1080 "stage pixels"; renderers scale it to fit.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BPModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const W = 1920, H = 1080;
  const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const MEDIA_EXT = {
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'],
    video: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv', 'avi', 'wmv'],
    audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'wma', 'opus']
  };
  function kindOf(name) {
    const ext = String(name).split('.').pop().toLowerCase();
    for (const k in MEDIA_EXT) if (MEDIA_EXT[k].includes(ext)) return k;
    if (ext === 'pptx' || ext === 'ppt' || ext === 'pps' || ext === 'ppsx') return 'powerpoint';
    if (ext === 'pdf') return 'pdf';
    if (ext === 'docx' || ext === 'doc') return 'word';
    if (ext === 'txt' || ext === 'usr' || ext === 'rtf') return 'text';
    if (ext === 'key') return 'keynote';
    if (ext === 'csv') return 'csv';
    // Claude artifact downloads and similar
    if (ext === 'html' || ext === 'htm') return 'html';
    if (ext === 'md' || ext === 'markdown') return 'markdown';
    if (ext === 'jsx' || ext === 'tsx') return 'react';
    if (ext === 'mmd' || ext === 'mermaid') return 'mermaid';
    return 'unknown';
  }

  const GROUP_COLORS = { verse: '#3d7bfd', chorus: '#e0457b', bridge: '#9b5de5', 'pre-chorus': '#f5a623', tag: '#20b2aa', intro: '#6c7a89', outro: '#6c7a89', ending: '#6c7a89', reading: '#2fa36b' };
  function groupColor(name) {
    const n = String(name || '').toLowerCase().replace(/\s*\d+$/, '').trim();
    return GROUP_COLORS[n] || '#5b6b8c';
  }

  function textElement(theme, text) {
    const t = (theme && theme.text) || {};
    const b = (theme && theme.box) || { x: 120, y: 140, w: 1680, h: 800 };
    return {
      id: uid('e'), kind: 'text', x: b.x, y: b.y, w: b.w, h: b.h, text: text || '',
      style: {
        font: t.font || 'Segoe UI', size: t.size || 80, color: t.color || '#ffffff', bold: !!t.bold, italic: !!t.italic,
        align: t.align || 'center', valign: t.valign || 'middle', shadow: t.shadow !== false, lineHeight: t.lineHeight || 1.2, fill: null, outline: null, autoFit: true
      }
    };
  }
  function newSlide(theme, text, extra) {
    const s = { id: uid('s'), elements: [], background: theme && theme.background ? JSON.parse(JSON.stringify(theme.background)) : { color: '#000000' }, notes: '', groupId: null, autoAdvance: 0, transition: null };
    if (text !== undefined && text !== null) s.elements.push(textElement(theme, text));
    return Object.assign(s, extra || {});
  }
  function newPresentation(name, opts) {
    return Object.assign({ id: uid('d'), type: 'presentation', name: name || 'Untitled', scope: 'playlist', folderId: null, themeId: null, slides: [], groups: [], arrangement: null, loop: false, created: Date.now(), modified: Date.now() }, opts || {});
  }
  // A media item is a one-slide document whose content is a single image, video or audio file.
  function newMediaDoc(file, name, kind, opts) {
    return Object.assign({ id: uid('d'), type: 'media', kind, name, file, scope: 'playlist', folderId: null, loop: false, scale: 'fit', volume: 1, inPoint: 0, outPoint: 0, end: 'stop', duration: 0, seconds: 0, created: Date.now(), modified: Date.now() }, opts || {});
  }
  // The look a plugin slide starts with, as its own bottom layer (a colour, optionally with a soft moving glow).
  // It's locked so it can't be dragged by accident; delete or hide it to use the slide background instead.
  function backdropLayer(fill, colors, glow) {
    return { id: uid('e'), kind: 'backdrop', name: 'Background', x: 0, y: 0, w: W, h: H, fill: fill === null ? null : (fill || '#0b1f3a'), glow: !!glow, colors: (colors || ['#3d7bfd', '#e0457b', '#20b2aa']).slice(0, 3), locked: true };
  }
  function newWheel(name, entries) {
    return newPresentation(name || 'Wheel', {
      type: 'presentation', subtype: 'wheel',
      slides: [{ id: uid('s'), background: { color: '#000000' }, notes: '', elements: [backdropLayer('#000000'), { id: uid('e'), kind: 'wheel', x: 0, y: 0, w: W, h: H, entries: entries || [], removed: [], removeAfterPick: true, title: name || '', colors: null, spinSeconds: 5, sound: true }] }]
    });
  }
  function newCountdown(name, mode, value) {
    return newPresentation(name || 'Countdown', {
      subtype: 'countdown',
      slides: [{ id: uid('s'), background: { color: '#000000' }, notes: '', elements: [
        backdropLayer('#0b1f3a'),
        { id: uid('e'), kind: 'timer', x: 260, y: 290, w: 1400, h: 500, mode: mode || 'duration', value: value || 300, endText: '', style: { font: 'Segoe UI', size: 300, color: '#ffffff', bold: true, align: 'center', valign: 'middle', shadow: true } }
      ] }]
    });
  }

  // Slides of a doc in display order (applies song arrangement if one is set).
  function orderedSlides(doc) {
    if (!doc) return [];
    if (doc.type === 'media') return [{ id: doc.id + '-m', media: true, notes: doc.notes || '' }];
    if (!doc.arrangement || !doc.arrangement.length || !doc.groups || !doc.groups.length) return doc.slides || [];
    const out = [];
    for (const gid of doc.arrangement) for (const s of doc.slides) if (s.groupId === gid) out.push(s);
    return out.length ? out : doc.slides;
  }

  // Plain-text <-> slides (used by the reflow editor and text imports).
  // A blank line starts a new slide. A line like [Chorus] starts a group.
  function slidesToReflow(doc) {
    const lines = [];
    let lastGroup = null;
    for (const s of doc.slides || []) {
      if (s.groupId && s.groupId !== lastGroup) {
        const g = (doc.groups || []).find(g => g.id === s.groupId);
        if (g) lines.push('[' + g.name + ']');
        lastGroup = s.groupId;
      }
      const t = (s.elements || []).find(e => e.kind === 'text');
      lines.push(t ? t.text : '');
      lines.push('');
    }
    return lines.join('\n').replace(/\n+$/, '\n');
  }
  function reflowToSlides(doc, text, theme) {
    const blocks = [];
    let group = null, cur = [];
    const flush = () => { if (cur.length) { blocks.push({ group, text: cur.join('\n') }); cur = []; } };
    for (const raw of String(text).replace(/\r/g, '').split('\n')) {
      const line = raw.replace(/\s+$/, '');
      const m = line.match(/^\[(.+)\]$/);
      if (m) { flush(); group = m[1].trim(); continue; }
      if (!line.trim()) { flush(); continue; }
      cur.push(line);
    }
    flush();
    const groups = [];
    const gid = name => {
      if (!name) return null;
      let g = (doc.groups || []).find(g => g.name.toLowerCase() === name.toLowerCase()) || groups.find(g => g.name.toLowerCase() === name.toLowerCase());
      if (!g) g = { id: uid('g'), name, color: groupColor(name) };
      if (!groups.includes(g)) groups.push(g);
      return g.id;
    };
    const old = doc.slides || [];
    const slides = blocks.map((b, i) => {
      const prev = old[i];
      let s;
      if (prev) {
        s = JSON.parse(JSON.stringify(prev));
        let t = s.elements.find(e => e.kind === 'text');
        if (!t) { t = textElement(theme, ''); s.elements.push(t); }
        t.text = b.text;
      } else s = newSlide(theme, b.text);
      s.groupId = gid(b.group);
      return s;
    });
    doc.slides = slides;
    doc.groups = groups;
    if (doc.arrangement) doc.arrangement = doc.arrangement.filter(id => groups.some(g => g.id === id));
    return doc;
  }

  function applyTheme(doc, theme) {
    if (!theme) return doc;
    doc.themeId = theme.id;
    for (const s of doc.slides || []) {
      s.background = JSON.parse(JSON.stringify(theme.background || { color: '#000' }));
      for (const e of s.elements) if (e.kind === 'text') {
        const t = theme.text || {};
        Object.assign(e.style, { font: t.font, size: t.size, color: t.color, bold: !!t.bold, italic: !!t.italic, align: t.align, valign: t.valign, shadow: t.shadow !== false });
        if (theme.box) Object.assign(e, theme.box);
      }
    }
    return doc;
  }

  return { W, H, uid, kindOf, MEDIA_EXT, groupColor, textElement, newSlide, newPresentation, newMediaDoc, newWheel, newCountdown, backdropLayer, orderedSlides, slidesToReflow, reflowToSlides, applyTheme };
});
