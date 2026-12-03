'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('settingsAPI', {
  get: () => ipcRenderer.invoke('settings:get'),
  update: (patch) => ipcRenderer.invoke('settings:update', patch),
  onState: (cb) => ipcRenderer.on('settings:state', (_e, data) => cb(data)),
  onMetrics: (cb) => ipcRenderer.on('settings:metrics', (_e, data) => cb(data)),
  temperatureHelp: () => ipcRenderer.send('settings:temp-help'),
  openAdventure: () => ipcRenderer.send('settings:open-adventure'),
  quit: () => ipcRenderer.send('settings:quit'),
  relaunch: () => ipcRenderer.send('settings:relaunch'),
  importSkin: () => ipcRenderer.invoke('settings:skin-import'),
  packs: () => ipcRenderer.invoke('settings:packs'),
  skinSheet: (packId, sheetId) => ipcRenderer.invoke('settings:sheet', packId, sheetId),
  removeSkin: (id) => ipcRenderer.invoke('settings:skin-remove', id),
  openSkinFolder: () => ipcRenderer.send('settings:skin-folder'),
  testEgg: (name) => ipcRenderer.send('settings:test-egg', name),
  setTitleBarTheme: (theme) => ipcRenderer.send('settings:titlebar', theme),
})
