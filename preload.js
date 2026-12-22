const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('host', {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  scanDevices: () => ipcRenderer.invoke('devices:scan'),
  lastScan: () => ipcRenderer.invoke('devices:last'),
  onDevices: (fn) => ipcRenderer.on('devices:update', (_e, scan) => fn(scan)),
  mouseGet: () => ipcRenderer.invoke('mouse:get'),
  mouseSet: (v) => ipcRenderer.invoke('mouse:set', v),
  setLoginItem: (on) => ipcRenderer.invoke('app:setLoginItem', on),
  getLoginItem: () => ipcRenderer.invoke('app:getLoginItem'),
  notify: (title, body) => ipcRenderer.invoke('app:notify', title, body),
  lookupModels: (keys) => ipcRenderer.invoke('models:lookup', keys),
  refreshModels: () => ipcRenderer.invoke('models:refresh'),
  onModels: (fn) => ipcRenderer.on('models:updated', () => fn()),
  rgbStatus: () => ipcRenderer.invoke('rgb:status'),
  rgbConnect: (opts) => ipcRenderer.invoke('rgb:connect', opts),
  rgbRescan: () => ipcRenderer.invoke('rgb:rescan'),
  rgbInstall: () => ipcRenderer.invoke('rgb:install'),
  rgbApply: (index, spec) => ipcRenderer.invoke('rgb:apply', index, spec),
  onRgb: (fn) => ipcRenderer.on('rgb:update', (_e, st) => fn(st)),
});
