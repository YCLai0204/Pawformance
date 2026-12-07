'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// 冒險視窗：讀狀態、叫遊戲的動作（主程序只接受 adventure.js 的 ACTIONS 裡的那些）
contextBridge.exposeInMainWorld('rpgAPI', {
  get: () => ipcRenderer.invoke('rpg:get'),
  packs: () => ipcRenderer.invoke('rpg:packs'),
  setMascot: (id) => ipcRenderer.invoke('rpg:set-mascot', id),
  skinSheet: (packId, sheetId) => ipcRenderer.invoke('rpg:sheet', packId, sheetId),
  skinBackground: (packId, file) => ipcRenderer.invoke('rpg:background', packId, file),
  act: (name, ...args) => ipcRenderer.invoke('rpg:act', name, args),
  onState: (cb) => ipcRenderer.on('rpg:state', (_e, data) => cb(data)),
  onBattle: (cb) => ipcRenderer.on('rpg:battle', (_e, data) => cb(data)),
  onGot: (cb) => ipcRenderer.on('rpg:got', (_e, data) => cb(data)),
  // 測試分頁（開發版才有；打包後主程序不理）
  dev: (name) => ipcRenderer.send('rpg:dev', name),
  openSettings: () => ipcRenderer.send('rpg:open-settings'),
  setTitleBarTheme: (theme) => ipcRenderer.send('rpg:titlebar', theme),
})
