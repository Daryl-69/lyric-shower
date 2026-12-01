// The settings window's only line to the app: read settings, change them, and a few named actions.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsBridge', {
  get: () => ipcRenderer.invoke('settings-get'),
  set: (patch) => ipcRenderer.send('set', patch),
  act: (name) => ipcRenderer.send('settings-act', name),
  on: (fn) => ipcRenderer.on('settings', (_e, v) => fn(v)),
});
