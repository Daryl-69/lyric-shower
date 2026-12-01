const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  on: (channel, fn) => ['now', 'settings', 'pointer'].includes(channel) && ipcRenderer.on(channel, (_e, v) => fn(v)),
  artwork: (meta) => ipcRenderer.invoke('artwork', meta), // a large cover for the Cover look
  send: (channel, v) => ['interactive', 'set', 'control', 'studio', 'share', 'open-settings'].includes(channel) && ipcRenderer.send(channel, v),
});
