'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('settingsAPI', {
  get: () => ipcRenderer.invoke('settings:get'),
  update: (patch) => ipcRenderer.invoke('settings:update', patch),
  onState: (cb) => ipcRenderer.on('settings:state', (_e, data) => cb(data)),
  onMetrics: (cb) => ipcRenderer.on('settings:metrics', (_e, data) => cb(data)),
  history: () => ipcRenderer.invoke('settings:history'), // 最近 5 分鐘的負載（每秒一個點）
  onHistoryPoint: (cb) => ipcRenderer.on('settings:history-point', (_e, point) => cb(point)),
  temperatureHelp: () => ipcRenderer.send('settings:temp-help'),
  openAdventure: () => ipcRenderer.send('settings:open-adventure'),
  quit: () => ipcRenderer.send('settings:quit'),
  relaunch: () => ipcRenderer.send('settings:relaunch'),
  packs: () => ipcRenderer.invoke('settings:packs'),
  skinSheet: (packId, sheetId) => ipcRenderer.invoke('settings:sheet', packId, sheetId),
  openSkinEditor: () => ipcRenderer.send('settings:skin-editor'), // 打開造型包視窗
  testEgg: (name) => ipcRenderer.send('settings:test-egg', name),
  setTitleBarTheme: (theme) => ipcRenderer.send('settings:titlebar', theme),
})
