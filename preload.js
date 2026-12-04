const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  info: () => ipcRenderer.invoke('app:info'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  loginMicrosoft: () => ipcRenderer.invoke('auth:microsoft'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  listSkins: () => ipcRenderer.invoke('skins:list'),
  importSkin: (req) => ipcRenderer.invoke('skins:import', req),
  deleteSkin: (id) => ipcRenderer.invoke('skins:delete', id),
  applySkin: (id, model) => ipcRenderer.invoke('skins:apply', { id, model }),
  openFolder: (which) => ipcRenderer.invoke('open:folder', which),
  launch: () => ipcRenderer.invoke('game:launch'),
  windowControl: (action) => ipcRenderer.send('window:control', action),
  onStatus: (cb) => ipcRenderer.on('status', (_e, p) => cb(p)),
  onLog: (cb) => ipcRenderer.on('log', (_e, m) => cb(m)),
  startUpdate: () => ipcRenderer.invoke('update:start'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, u) => cb(u)),
  onClosed: (cb) => ipcRenderer.on('game:closed', (_e, code) => cb(code)),
});
