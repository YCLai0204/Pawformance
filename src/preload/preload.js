'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('crabAPI', {
  onMetrics: (cb) => ipcRenderer.on('metrics', (_e, data) => cb(data)),
  onConfig: (cb) => ipcRenderer.on('config', (_e, data) => cb(data)),
  onLayout: (cb) => ipcRenderer.on('layout', (_e, data) => cb(data)),
  onPerches: (cb) => ipcRenderer.on('perches', (_e, data) => cb(data)),
  onCursor: (cb) => ipcRenderer.on('cursor', (_e, data) => cb(data)),
  onMouseReset: (cb) => ipcRenderer.on('mouse-reset', () => cb()),
  refreshMouse: () => ipcRenderer.send('refresh-mouse'),
  onEgg: (cb) => ipcRenderer.on('egg', (_e, name) => cb(name)),
  onKeys: (cb) => ipcRenderer.on('keys', (_e, keys) => cb(keys)),
  onIdle: (cb) => ipcRenderer.on('idle', (_e, seconds) => cb(seconds)),
  onLeisure: (cb) => ipcRenderer.on('leisure', (_e, value) => cb(value)),
  onPointer: (cb) => ipcRenderer.on('pointer', (_e, pos) => cb(pos)),
  onRpgFx: (cb) => ipcRenderer.on('rpg-fx', (_e, fx) => cb(fx)),
  salmonEggAt: (screenX) => ipcRenderer.send('salmon-egg-x', screenX),
  setExpanded: (value) => ipcRenderer.send('set-expanded', value),
  dropOnDisplay: (id) => ipcRenderer.send('drop-on-display', id),
  getLayout: () => ipcRenderer.invoke('get-layout'),
  getConfig: () => ipcRenderer.invoke('get-config'),
  packs: () => ipcRenderer.invoke('mascot:packs'),
  skinSheet: (packId, sheetId) => ipcRenderer.invoke('mascot:sheet', packId, sheetId),
  setInteractive: (value) => ipcRenderer.send('set-interactive', value),
  setHotZone: (zone) => ipcRenderer.send('hot-zone', zone),
  showMenu: () => ipcRenderer.send('show-menu'),
  openSettings: () => ipcRenderer.send('open-settings'),
})
