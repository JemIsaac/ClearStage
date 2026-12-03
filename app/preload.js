// Safe bridge between the windows and the main process.
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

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
  // Spelling (the Windows spell checker, set to Australian English)
  spell: { wrong: w => { try { return webFrame.isWordMisspelled(w); } catch (e) { return false; } }, suggest: w => { try { return webFrame.getWordSuggestions(w); } catch (e) { return []; } } },
  pathForFile: f => { try { return webUtils.getPathForFile(f); } catch (e) { return f.path || ''; } }
});
