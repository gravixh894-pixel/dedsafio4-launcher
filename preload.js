const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  info: () => ipcRenderer.invoke('app:info'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  loginMicrosoft: () => ipcRenderer.invoke('auth:microsoft'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  listMods: () => ipcRenderer.invoke('mods:list'),
  toggleMod: (file) => ipcRenderer.invoke('mods:toggle', file),
  openFolder: (which) => ipcRenderer.invoke('open:folder', which),
  launch: () => ipcRenderer.invoke('game:launch'),
  windowControl: (action) => ipcRenderer.send('window:control', action),
  onStatus: (cb) => ipcRenderer.on('status', (_e, p) => cb(p)),
  onLog: (cb) => ipcRenderer.on('log', (_e, m) => cb(m)),
  onClosed: (cb) => ipcRenderer.on('game:closed', (_e, code) => cb(code)),
});
