'use strict'

// 造型包視窗（skin-editor.js）：畫面只拿得到這幾個功能，讀寫檔案都在主程序檢查
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('editorAPI', {
  current: () => ipcRenderer.invoke('editor:current'),
  onOpened: (cb) => ipcRenderer.on('editor:opened', (_e, data) => cb(data)),
  onClosed: (cb) => ipcRenderer.on('editor:closed', (_e, why) => cb(why)),
  editPack: (id) => ipcRenderer.invoke('editor:edit', id),
  newPack: (info) => ipcRenderer.invoke('editor:new', info),
  copyPack: (srcId, info) => ipcRenderer.invoke('editor:copy', srcId, info),
  exportPack: (id) => ipcRenderer.invoke('editor:export', id),
  save: (raw) => ipcRenderer.invoke('editor:save', raw),
  check: (raw) => ipcRenderer.invoke('editor:check', raw),
  setDirty: (v) => ipcRenderer.send('editor:dirty', v),
  image: (file) => ipcRenderer.invoke('editor:image', file),
  addImage: (folder) => ipcRenderer.invoke('editor:add-image', folder),
  addBackground: () => ipcRenderer.invoke('editor:add-background'),
  listBackgrounds: () => ipcRenderer.invoke('editor:list-backgrounds'),
  moveImage: (file, folder) => ipcRenderer.invoke('editor:move-image', file, folder),
  pickFrames: () => ipcRenderer.invoke('editor:pick-frames'),
  writeImage: (name, dataUrl, folder) => ipcRenderer.invoke('editor:write-image', name, dataUrl, folder),
  showFolder: () => ipcRenderer.send('editor:show-folder'),
  setTitleBarTheme: (theme) => ipcRenderer.send('editor:titlebar', theme),
  // 管理：裝好的造型包、原本的地圖和角色
  skinsState: () => ipcRenderer.invoke('skins:state'),
  onSkinsState: (cb) => ipcRenderer.on('skins:state', (_e, data) => cb(data)),
  updateSkins: (patch) => ipcRenderer.invoke('skins:update', patch),
  importSkin: () => ipcRenderer.invoke('skins:import'),
  // 拖進視窗的檔案或資料夾：畫面拿不到路徑，在這裡換成路徑交給主程序（主程序會再檢查）
  importDropped: (file) => ipcRenderer.invoke('skins:import-path', webUtils.getPathForFile(file)),
  installExample: () => ipcRenderer.invoke('skins:example-install'),
  exportExample: () => ipcRenderer.invoke('skins:example-export'),
  removeSkin: (id) => ipcRenderer.invoke('skins:remove', id),
  openSkinsFolder: () => ipcRenderer.send('skins:folder'),
  relaunch: () => ipcRenderer.send('skins:relaunch'),
})
