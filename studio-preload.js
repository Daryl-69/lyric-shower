const { contextBridge, ipcRenderer } = require('electron');

// What the studio page may ask of the app.
contextBridge.exposeInMainWorld('studio', {
  nowPlaying: () => ipcRenderer.invoke('now-playing'),
  artwork: (meta) => ipcRenderer.invoke('artwork', meta),
  direct: (req) => ipcRenderer.invoke('direct', req),
  save: (name, bytes) => ipcRenderer.invoke('save-video', name, bytes),
  reveal: () => ipcRenderer.send('reveal'),
  onNow: (fn) => ipcRenderer.on('studio-now', (_e, v) => fn(v)),
});
