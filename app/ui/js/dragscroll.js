// While dragging something (an item, a slide, a file), hold it near the top or bottom of a list or the slide
// area and it scrolls, faster the closer you get to the edge. (The mouse wheel doesn't work during a drag.)
(function () {
  const EDGE = 70, MAX = 22;
  let box = null, speed = 0, raf = 0, lastMove = 0;
  const scrollable = el => {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.nodeType !== 1) continue;
      const st = getComputedStyle(el);
      if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 4) return el;
    }
    return null;
  };
  function tick() {
    raf = 0;
    if (!box || !speed || Date.now() - lastMove > 400) { speed = 0; return; } // no dragover for a bit: the drag ended
    box.scrollTop += speed;
    raf = requestAnimationFrame(tick);
  }
  document.addEventListener('dragover', e => {
    lastMove = Date.now();
    const el = scrollable(e.target);
    if (!el) { speed = 0; return; }
    const r = el.getBoundingClientRect(), y = e.clientY;
    const top = y - r.top, bottom = r.bottom - y;
    const zone = Math.min(EDGE, r.height / 4);
    let v = 0;
    if (top < zone && el.scrollTop > 0) v = -MAX * Math.pow(1 - top / zone, 1.6);
    else if (bottom < zone && el.scrollTop + el.clientHeight < el.scrollHeight) v = MAX * Math.pow(1 - bottom / zone, 1.6);
    box = el; speed = Math.round(v * 10) / 10;
    if (speed && !raf) raf = requestAnimationFrame(tick);
  }, true);
  const stop = () => { speed = 0; box = null; };
  document.addEventListener('drop', stop, true);
  document.addEventListener('dragend', stop, true);
})();
