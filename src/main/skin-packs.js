'use strict'

/**
 * 造型包在主程序這邊的管理：這次啟動載入了哪些、匯入、裝範例造型包、匯出範例、刪除。
 * 檢查和讀寫檔案在 skins.js；造型包視窗（管理和編輯器）在 skin-editor.js，透過 main.js 呼叫這裡。
 * 裝新的、刪掉、啟用停用都要重新啟動才生效：changed() 是 true 的時候畫面會出現「重新啟動」。
 *
 * 從 main.js 拆出來（2026-12-10）；hooks：
 *   userData()      設定資料夾（造型包在裡面的 skins）
 *   config()        現在的設定（讀 disabledPacks）
 *   update(patch)   改設定（重新匯入、刪掉時把它從停用清單拿掉）
 */

const { app, dialog, shell } = require('electron')
const fs = require('fs')
const path = require('path')

const skins = require('./skins')
// 冒險模式的資料：載入的造型包要加進去（在冒險模式讀存檔之前）
const D = require('../renderer/rpg-data')

function createSkinPacks(hooks) {
  // 這次啟動載入的造型包（啟用、檢查通過的）
  let state = { list: [], packs: [] }
  let changed = false

  const userData = () => hooks.userData()
  const disabled = () => hooks.config().disabledPacks

  /** 啟動時讀造型包，把內容加進冒險模式的清單（要在冒險模式讀存檔之前）。 */
  function load() {
    try {
      state = skins.loadPacks(userData(), disabled())
      for (const p of state.packs) D.addPack(p)
    } catch (err) {
      console.error('[skins] 讀造型包失敗：', err)
      state = { list: [], packs: [] }
    }
  }

  /** 造型包視窗列表用：重新看一次資料夾（剛匯入、刪掉的也看得到），但不會改這次已經載入的內容。 */
  function list() {
    try {
      return skins.loadPacks(userData(), disabled()).list.map((x) => ({
        ...x,
        loaded: state.packs.some((p) => p.id === x.id),
      }))
    } catch (_) {
      return []
    }
  }

  /** 造型包的角色（這次有載入的）。 */
  function char(id) {
    for (const p of state.packs) for (const c of p.characters) if (c.id === id) return c
    return null
  }

  /**
   * 匯入造型包：.pawpack／.zip 檔、資料夾裡的 pack.json 或整個資料夾 → 檢查 → 複製進來。
   * p 沒給就跳出選檔案的視窗（Windows 的選檔案視窗不能選資料夾，所以資料夾是選裡面的 pack.json）。
   */
  async function importPack(p, parent) {
    if (!p) {
      const res = await dialog.showOpenDialog(parent, {
        title: '選造型包（.pawpack、.zip，或造型包資料夾裡的 pack.json）',
        properties: ['openFile'],
        filters: [{ name: '爪印造型包', extensions: ['pawpack', 'zip', 'json'] }],
      })
      if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
      p = res.filePaths[0]
    }
    const r = skins.importPackPath(p, userData())
    if (r.ok) {
      if (!r.same) changed = true
      // 之前停用過同一個 id 的話，重新匯入就當作要用
      if (disabled().includes(r.id)) hooks.update({ disabledPacks: disabled().filter((x) => x !== r.id) })
    }
    return r
  }

  /**
   * 範例造型包（examples/skins/example，npm run example-pack 產生）：打包後在 resources\example-skin
   * （extraResources，在 asar 外面，跟 probe.ps1 一樣），開發時直接用專案裡的。
   */
  function exampleDir() {
    const packed = path.join(process.resourcesPath || '', 'example-skin')
    if (process.resourcesPath && fs.existsSync(path.join(packed, 'pack.json'))) return packed
    return path.join(app.getAppPath(), 'examples', 'skins', 'example')
  }

  /** 把範例造型包裝進來；已經裝了的話先問（重新裝會換回原本的樣子，改過的會不見）。 */
  async function installExample(parent) {
    const dir = exampleDir()
    if (!fs.existsSync(path.join(dir, 'pack.json'))) return { ok: false, errors: ['找不到範例造型包'] }
    if (list().some((x) => x.id === 'example')) {
      const res = await dialog.showMessageBox(parent, {
        type: 'question',
        title: '範例造型包',
        message: '已經裝了範例造型包',
        detail: '重新裝會換回原本的樣子，在編輯器裡改過的地方會不見。要重新裝嗎？',
        buttons: ['重新裝', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      })
      if (res.response !== 0) return { ok: false, canceled: true }
    }
    return importPack(dir, parent)
  }

  /** 把範例造型包複製到選的地方，打開來看 pack.json 和圖怎麼寫。 */
  async function exportExample(parent) {
    const src = exampleDir()
    if (!fs.existsSync(path.join(src, 'pack.json'))) return { ok: false, error: '找不到範例造型包' }
    const res = await dialog.showOpenDialog(parent, { title: '選要把範例造型包放在哪裡（會在裡面建一個「範例造型包」資料夾）', properties: ['openDirectory', 'createDirectory'] })
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
    const target = path.join(res.filePaths[0], '範例造型包')
    if (fs.existsSync(target)) return { ok: false, error: '那裡已經有「範例造型包」資料夾了，換個地方' }
    try {
      fs.cpSync(src, target, { recursive: true })
    } catch (err) {
      return { ok: false, error: `複製失敗（${err.message}）` }
    }
    shell.showItemInFolder(path.join(target, 'pack.json'))
    return { ok: true, dir: target }
  }

  /** 刪掉造型包（先問一次）。 */
  async function remove(id, parent) {
    const item = list().find((x) => x.id === id)
    if (!item) return { ok: false }
    const res = await dialog.showMessageBox(parent, {
      type: 'warning',
      title: '刪掉造型包',
      message: `要刪掉「${item.name}」嗎？`,
      detail: '造型包的檔案會刪掉。冒險的進度會留在存檔裡，之後再匯入同一個造型包就會回來。重新啟動後生效。',
      buttons: ['刪掉', '取消'],
      defaultId: 1,
      cancelId: 1,
    })
    if (res.response !== 0) return { ok: false, canceled: true }
    const ok = skins.removePack(id, userData())
    if (ok) {
      changed = true
      if (disabled().includes(id)) hooks.update({ disabledPacks: disabled().filter((x) => x !== id) })
    }
    return { ok }
  }

  /** 打開造型包資料夾（沒有的話先建）。 */
  function openFolder() {
    const dir = skins.skinsDir(userData())
    fs.mkdirSync(dir, { recursive: true })
    shell.openPath(dir)
  }

  return {
    load,
    list,
    char,
    importPack,
    installExample,
    exportExample,
    remove,
    openFolder,
    /** 這次載入的造型包。 */
    packs: () => state.packs,
    /** 這次載入的造型包角色 id（「造型包 id:角色 id」）。 */
    mascots: () => state.packs.flatMap((p) => p.characters.map((c) => c.id)),
    /** 造型包的圖（data URL），只限這次載入的造型包。 */
    sheet: (packId, sheetId) => skins.sheetDataUrl(userData(), state.packs, packId, sheetId),
    background: (packId, file) => skins.backgroundDataUrl(userData(), state.packs, packId, file),
    /** 裝新的、刪掉、啟用停用、改內容過了（要重新啟動才生效）。 */
    changed: () => changed,
    markChanged: () => { changed = true },
  }
}

module.exports = { createSkinPacks }
