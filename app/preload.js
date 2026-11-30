// Safe bridge between the windows and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(ch, ...args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (r && typeof r === 'object' && r.__error) throw new Error(r.__error);
  return r;
}

contextBridge.exposeInMainWorld('bp', {
  isElectron: true,
  call,
  on: (ch, fn) => { const h = (e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); },
  send: (ch, d) => ipcRenderer.send(ch, d),
  pathForFile: f => { try { return webUtils.getPathForFile(f); } catch (e) { return f.path || ''; } }
});
