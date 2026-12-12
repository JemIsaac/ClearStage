(function () {
  const MAC = /Mac/.test(navigator.platform || navigator.userAgent);
  window.IS_MAC = MAC;
  window.keyLabel = s => MAC && typeof s === 'string' && s.includes('Ctrl') ? s.replace(/Ctrl\+(?=\S)/g, '⌘').replace(/Ctrl ?/g, '⌘').replace(/Alt\+/g, '⌥') : s;
  if (!MAC) return;
  document.documentElement.classList.add('mac');
  for (const P of [KeyboardEvent.prototype, MouseEvent.prototype]) {
    const c = Object.getOwnPropertyDescriptor(P, 'ctrlKey'), m = Object.getOwnPropertyDescriptor(P, 'metaKey');
    if (c && m) Object.defineProperty(P, 'ctrlKey', { configurable: true, enumerable: true, get() { return c.get.call(this) || m.get.call(this); } });
  }
  const fix = root => {
    for (const el of root.querySelectorAll('[title*="Ctrl"]')) el.title = keyLabel(el.title);
    for (const el of root.querySelectorAll('kbd')) if (el.textContent.includes('Ctrl')) el.textContent = keyLabel(el.textContent);
  };
  document.addEventListener('DOMContentLoaded', () => fix(document));
  const KEYS = { undo: 'z', redo: 'z', cut: 'x', copy: 'c', paste: 'v', selectAll: 'a' };
  const editing = el => el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit)$/.test(el.type)));
  if (window.bp) bp.on('menu:edit', a => {
    const el = document.activeElement;
    if (editing(el)) return bp.call('edit:native', a);
    const key = KEYS[a]; if (!key) return;
    (el && el !== document.body ? el : document).dispatchEvent(new KeyboardEvent('keydown', { key, code: 'Key' + key.toUpperCase(), metaKey: true, shiftKey: a === 'redo', bubbles: true, cancelable: true }));
  });
})();
