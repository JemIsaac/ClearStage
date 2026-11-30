// Backgrounds that come with ClearStage: photos and seamless looping videos.
// Pick one for a slide, a theme, or add it to the playlist as its own item.
(function () {
  const { h, toast } = UI;
  const BG = window.Backgrounds = {};
  let cache = null;
  BG.list = async () => { if (!cache) { try { cache = await bp.call('bg:list'); } catch (e) { cache = []; } if (!Array.isArray(cache)) cache = []; } return cache; };

  // Shows the collection; resolves with { file, kind, title, path } (already stored in ClearStage) or null
  BG.pick = (opts = {}) => new Promise(async resolve => {
    const items = await BG.list();
    let filter = opts.kind || 'all', done = false;
    const grid = h('div.bg-grid');
    const tabs = h('div.seg.bg-tabs');
    const finish = v => { if (done) return; done = true; m.close(); resolve(v); };
    const paint = () => {
      tabs.innerHTML = '';
      for (const [k, l] of [['all', 'All'], ['video', 'Moving'], ['image', 'Still']]) tabs.append(h('button' + (filter === k ? '.on' : ''), { onclick: () => { filter = k; paint(); } }, l));
      grid.innerHTML = '';
      const list = items.filter(i => filter === 'all' || i.kind === filter);
      if (!list.length) grid.append(h('p.muted', null, 'No backgrounds found.'));
      for (const it of list) {
        const thumb = h('div.bg-thumb', null, h('img', { src: it.thumbUrl, alt: '', loading: 'lazy' }), it.kind === 'video' ? h('span.bg-badge', null, UI.icon('play', 10), ' ' + (it.seconds || '') + 's loop') : null);
        if (it.kind === 'video') {
          let vid;
          thumb.addEventListener('mouseenter', () => { vid = h('video', { src: it.url, muted: true, loop: true, autoplay: true, playsInline: true }); vid.muted = true; thumb.appendChild(vid); vid.play().catch(() => {}); });
          thumb.addEventListener('mouseleave', () => { if (vid) { vid.pause(); vid.remove(); vid = null; } });
        }
        const card = h('button.bg-card', { title: it.title + ' — ' + (it.tags || []).join(', '), onclick: async () => {
          card.classList.add('busy');
          const r = await bp.call('bg:use', it.id);
          if (!r || r.__error) { card.classList.remove('busy'); return toast((r && r.__error) || 'Couldn’t use that background', 'error'); }
          finish(r);
        } }, thumb, h('span.bg-name', null, it.title));
        grid.append(card);
      }
    };
    const m = UI.modal(opts.title || 'Backgrounds', body => {
      body.classList.add('bg-body');
      body.append(h('div.bg-top', null, tabs, h('span.grow'), h('span.hint', null, 'Hover a moving one to preview it')), grid,
        h('p.hint.bg-more', null, 'Want more? Free photos and videos: ', h('button.link', { onclick: () => bp.call('open:url', 'https://www.pexels.com/search/videos/worship%20background/') }, 'Pexels'), ' · ', h('button.link', { onclick: () => bp.call('open:url', 'https://pixabay.com/videos/search/background/') }, 'Pixabay'), ' — download, then drag them into ClearStage.'));
    }, { width: 860, buttons: [{ label: 'Cancel', onClick: c => c() }], onClose: () => { if (!done) { done = true; resolve(null); } } });
    paint();
  });

  // Add a background to the playlist as its own item (videos loop)
  BG.addToPlaylist = async () => {
    const r = await BG.pick({ title: 'Add a background' }); if (!r) return;
    const docs = await Importer.importPaths([r.path], { scope: 'playlist', noSave: true });
    for (const d of docs) { d.name = r.title; if (d.kind === 'video') { d.loop = true; d.end = 'loop'; d.volume = 0; } S.saveDoc(d); if (d.kind === 'video') Importer.videoInfo(d); }
    if (docs.length) { S.insertDocs(docs); toast('Added “' + r.title + '”'); }
  };
})();
