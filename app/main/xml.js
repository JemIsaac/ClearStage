// Tiny XML parser producing { name, attrs, children, text } trees. Good enough for Office XML.
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}
function parseXML(src) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const node = { name: m[3], attrs: {}, children: [], text: '', parent: top };
      const ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
      while ((a = ar.exec(m[4] || ''))) node.attrs[a[1]] = decode(a[3] !== undefined ? a[3] : a[4]);
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) {
      if (m[6].trim() || top.name.endsWith(':t')) top.text += decode(m[6]);
    }
  }
  return root;
}
// Helpers: find direct children / descendants by tag name (prefix-insensitive with "*:name").
const match = (n, name) => name.startsWith('*:') ? n.name.split(':').pop() === name.slice(2) : n.name === name;
function kids(n, name) { return n ? n.children.filter(c => match(c, name)) : []; }
function kid(n, name) { return n ? n.children.find(c => match(c, name)) || null : null; }
function all(n, name, out = []) { if (!n) return out; for (const c of n.children) { if (match(c, name)) out.push(c); all(c, name, out); } return out; }
function first(n, name) { if (!n) return null; for (const c of n.children) { if (match(c, name)) return c; const f = first(c, name); if (f) return f; } return null; }
function path(n, ...names) { let cur = n; for (const nm of names) { cur = kid(cur, nm); if (!cur) return null; } return cur; }

module.exports = { parseXML, kids, kid, all, first, path };
