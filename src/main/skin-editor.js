'use strict'

/**
 * 造型包視窗的主程序這一邊（docs/skins.md「造型包視窗與編輯器」）：開視窗、管理裝好的造型包、編輯器讀寫 pack.json 和圖片。
 *
 * skins 資料夾裡每一個資料夾就是一個造型包（資料夾名稱 = id）。編輯器直接編這些資料夾，存了重新啟動才生效；
 * 新增、複製都只要取名字，直接建在 skins 裡（複製出來的先停用），外面的資料夾用「匯入」放進來、「匯出」複製出去。
 * 改壞了只會變成「有問題，沒有載入」，冒險的進度都還在存檔裡。
 * 畫面那邊只拿得到資料夾裡的相對路徑：讀哪張圖、寫哪張圖都在這裡檢查是不是在資料夾裡面、是不是 PNG（背景圖也收 JPG）、有沒有超過上限。
 */

const fs = require('fs')
const path = require('path')
const { app, BrowserWindow, dialog, ipcMain, shell, screen } = require('electron')
const skins = require('./skins')

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const MAX_PICK = 256 // 拼圖一次最多選幾張

/** PNG 的寬高（從記憶體裡的檔頭讀），不是 PNG 回傳 null。 */
function pngBufSize(buf) {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG) || buf.toString('ascii', 12, 16) !== 'IHDR') return null
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

/** 一張圖能不能用：PNG、檔案和尺寸沒超過造型包的上限。可以的話回傳 { w, h }，不行回傳 { error }。 */
function checkPng(buf) {
  const L = skins.LIMITS
  if (buf.length > L.imageBytes) return { error: `圖片太大了（${(buf.length / 1048576).toFixed(1)} MB，上限 8 MB）` }
  const size = pngBufSize(buf)
  if (!size) return { error: '不是 PNG 圖片，或檔案壞掉了' }
  if (!size.w || !size.h || size.w > L.imageSide || size.h > L.imageSide) return { error: `圖片太大了（${size.w}×${size.h}，上限 4096×4096）` }
  return size
}

const dataUrl = (buf, type = 'png') => `data:image/${type === 'jpg' ? 'jpeg' : 'png'};base64,${buf.toString('base64')}`

/**
 * 背景圖（PNG 或 JPG）能不能用：照檔案內容看種類（skins.js 的 imageSize 只讀檔頭），檔案和尺寸沒超過上限。
 * 可以的話回傳 { w, h, type }，不行回傳 { error }。
 */
function checkImageFile(file) {
  const L = skins.LIMITS
  const bytes = fs.statSync(file).size
  if (bytes > L.imageBytes) return { error: `圖片太大了（${(bytes / 1048576).toFixed(1)} MB，上限 8 MB）` }
  const size = skins.imageSize(file)
  if (!size) return { error: '不是 PNG 或 JPG 圖片，或檔案壞掉了' }
  if (!size.w || !size.h || size.w > L.imageSide || size.h > L.imageSide) return { error: `圖片太大了（${size.w}×${size.h}，上限 4096×4096）` }
  return size
}

/** 檔名 → 小寫英數、- 和 _ 的樣子（當 sheet id 和檔名用），中文之類的換掉；全部換掉了就用 fallback。 */
function safeName(name, fallback = 'image') {
  const s = String(name || '').toLowerCase().replace(/\.png$/i, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 36)
  return /^[a-z0-9]/.test(s) ? s : fallback
}

/**
 * 圖片的資料夾（docs/skins.md「圖片的資料夾」）：照用途分成 images 底下的幾類，backgrounds 是地圖的背景圖
 * （在地圖頁的「背景」分頁管，不是 sprite sheet）。不認得的類別當成 other。
 * 舊的造型包直接放在 images 底下的也讀得到（編輯器顯示成「還沒分類」）。
 */
const FOLDERS = ['characters', 'monsters', 'items', 'other', 'backgrounds']
const folderOf = (f) => (FOLDERS.includes(f) ? f : 'other')
const BG_EXTS = ['.png', '.jpg', '.jpeg']

/** images/類別 資料夾裡還沒用過的檔名（hero.png、hero-2.png……），回傳相對路徑。 */
function freeImagePath(dir, base, folder, ext = '.png') {
  const sub = `images/${folderOf(folder)}`
  fs.mkdirSync(path.join(dir, sub), { recursive: true })
  for (let i = 1; i < 1000; i++) {
    const rel = `${sub}/${base}${i > 1 ? `-${i}` : ''}${ext}`
    if (!fs.existsSync(path.join(dir, rel))) return rel
  }
  return `${sub}/${base}-${Date.now()}${ext}`
}

/**
 * 造型包視窗：管理裝好的造型包、原本的地圖和角色，加上編輯器（直接編 skins 裡的造型包，重新啟動才生效）。
 * opts:
 *   userData()  使用者資料夾（找裝好的造型包）
 *   icon()      視窗圖示
 *   theme()     'light' | 'dark'，標題列的顏色
 *   titlebar    { colors: { light, dark }, height }，跟設定視窗一樣自己畫標題列
 *   state()     管理頁要的資料（main.js 的 skinsWindowState）
 *   update(patch)            改設定（hiddenMascots、hiddenRegions、disabledPacks），不合法回傳 false
 *   importSkin(parent, file) 匯入（file 沒給就跳出選檔案的視窗；拖進來的有 file），removeSkin(id, parent) 刪掉（先問一次）
 *   openSkinsFolder()        在檔案總管打開裝造型包的資料夾
 *   relaunch()               重新啟動
 *   installExample(parent)   把範例造型包裝進來，exportExample(parent) 複製到選的地方
 *   changed()                造型包的檔案改了（新增、複製、儲存）：要重新啟動才生效
 *   disablePack(id)          停用這個造型包（複製出來的先停用）
 */
function createSkinEditor(opts) {
  let win = null
  let dir = null     // 正在編的資料夾（絕對路徑）
  let dirty = false  // 畫面那邊有沒存的修改

  const owns = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents
  const parent = () => (win && !win.isDestroyed() ? win : undefined)

  function applyTitleBar(theme) {
    if (!win || win.isDestroyed()) return
    const c = opts.titlebar.colors[theme === 'light' ? 'light' : 'dark']
    try {
      win.setTitleBarOverlay({ color: c.color, symbolColor: win.isFocused() ? c.symbolColor : c.inactive, height: opts.titlebar.height })
      win.setBackgroundColor(c.color)
    } catch (_) { /* 舊版 Windows 不支援就維持原樣 */ }
  }

  function open({ inactive = false } = {}) {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      if (inactive) win.showInactive()
      else {
        win.show()
        win.focus()
      }
      return win
    }
    const work = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const c = opts.titlebar.colors[opts.theme()]
    win = new BrowserWindow({
      width: Math.min(1180, work.width - 40),
      height: Math.min(820, work.height - 40),
      minWidth: 860,
      minHeight: 560,
      title: '爪印 Pawformance 造型包',
      icon: opts.icon(),
      autoHideMenuBar: true,
      backgroundColor: c.color,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: c.color, symbolColor: c.symbolColor, height: opts.titlebar.height },
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'editor-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    win.setMenu(null)
    // 檔案拖進視窗時 Electron 預設會把它當網頁打開：一律不換頁（拖曳匯入由畫面自己處理）
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.on('console-message', (_e, level, message, line, source) => {
      if (level >= 2) console.error(`[editor] ${source}:${line} ${message}`)
    })
    win.loadFile(path.join(__dirname, '..', 'renderer', 'editor.html'))
    const reveal = () => {
      if (win && !win.isDestroyed() && !win.isVisible()) {
        if (inactive) win.showInactive()
        else win.show()
      }
    }
    win.once('ready-to-show', reveal)
    win.webContents.once('did-finish-load', () => setTimeout(reveal, 300))
    win.on('focus', () => applyTitleBar(opts.theme()))
    win.on('blur', () => applyTitleBar(opts.theme()))
    // 有沒存的修改：關掉前問一下
    win.on('close', (e) => {
      if (dirty && !confirmDiscard('關掉視窗')) e.preventDefault()
    })
    win.on('closed', () => {
      win = null
      dirty = false
    })
    return win
  }

  /** 有沒存的修改時問要不要丟掉；回傳 true 是可以繼續。 */
  function confirmDiscard(what) {
    if (!dirty) return true
    const r = dialog.showMessageBoxSync(parent(), {
      type: 'question',
      title: '造型包',
      message: '有修改還沒儲存',
      detail: `要不存就${what}嗎？`,
      buttons: [`不存，${what}`, '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    return r === 0
  }

  function readPack(d) {
    const file = path.join(d, 'pack.json')
    const st = fs.statSync(file)
    if (st.size > skins.LIMITS.packJson) throw new Error('pack.json 太大了（上限 1 MB）')
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('pack.json 的內容要是一個物件 { … }')
    return raw
  }

  /** 照現在資料夾裡的檔案檢查一次（跟匯入時一樣的檢查）。 */
  function check() {
    const r = skins.validatePack(dir)
    return { ok: r.ok, errors: r.errors, warnings: r.warnings }
  }

  const skinsRoot = () => skins.skinsDir(opts.userData())
  const packDir = (id) => path.join(skinsRoot(), id)
  const editId = () => (dir ? path.basename(dir) : null)

  /** 打開 skins 裡的造型包 id：讀 pack.json，之後讀寫圖片都限定在這個資料夾裡。 */
  function openPack(id) {
    if (typeof id !== 'string' || !skins.PACK_ID.test(id)) return { ok: false, error: '找不到這個造型包' }
    const d = packDir(id)
    try {
      const raw = readPack(d)
      dir = path.resolve(d)
      dirty = false
      return { ok: true, id, dir, raw, check: check() }
    } catch (e) {
      return { ok: false, error: e.code === 'ENOENT' ? '這個造型包的資料夾裡沒有 pack.json' : `pack.json 讀不懂（${e.message}）` }
    }
  }

  /** 不再編這個造型包（被刪掉、被匯入的換掉）：畫面回到「開始編輯」。 */
  function closePack(why) {
    if (!dir) return
    dir = null
    dirty = false
    if (win && !win.isDestroyed()) win.webContents.send('editor:closed', why)
  }

  /** 新的造型包的名字、id 檢查：id 不能跟 skins 裡已經有的重複（資料夾名稱就是 id）。 */
  function checkNew(info) {
    if (!info || typeof info !== 'object') return { error: '格式不對' }
    const id = String(info.id || '')
    const name = String(info.name || '').trim().slice(0, 30)
    if (!skins.PACK_ID.test(id)) return { error: 'id 只能用小寫英文、數字和 -（最多 32 個字，第一個字是英文或數字）' }
    if (!name) return { error: '要填名字' }
    if (fs.existsSync(packDir(id))) return { error: `已經有 id 是「${id}」的造型包了，換一個 id` }
    return { id, name, author: String(info.author || '').trim().slice(0, 30) }
  }

  /** 檔案在正在編的資料夾裡面、是 PNG（exts 給了的話是那幾種）的話回傳絕對路徑，不然 null。 */
  function insidePng(file, exts = ['.png']) {
    if (!dir || typeof file !== 'string' || !file) return null
    const abs = path.resolve(dir, file)
    if (!abs.startsWith(dir + path.sep) || !exts.includes(path.extname(abs).toLowerCase())) return null
    try {
      if (!fs.lstatSync(abs).isFile() || !skins.insideFolder(dir, abs)) return null
    } catch (_) {
      return null
    }
    return abs
  }

  /** 資料夾裡的相對路徑（pack.json 裡用 / 分隔）。 */
  const rel = (abs) => path.relative(dir, abs).split(path.sep).join('/')

  const writeJson = (file, raw) => {
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(raw, null, 2) + '\n')
    skins.renameRetry(tmp, file)
  }

  // ---------------------------------------------------------------- IPC

  ipcMain.handle('editor:current', (e) => (owns(e) && dir ? openPack(editId()) : null))

  // 編輯 skins 裡的一個造型包（存了重新啟動才生效）
  ipcMain.handle('editor:edit', (e, id) => {
    if (!owns(e)) return { ok: false }
    if (id === editId()) return openPack(id)
    if (!confirmDiscard('換編別的造型包')) return { ok: false, canceled: true }
    return openPack(id)
  })

  // 新增：只要取名字，直接在 skins 裡建一個 id 名字的資料夾和空的 pack.json
  ipcMain.handle('editor:new', (e, info) => {
    if (!owns(e)) return { ok: false }
    const c = checkNew(info)
    if (c.error) return { ok: false, error: c.error }
    if (!confirmDiscard('開新的造型包')) return { ok: false, canceled: true }
    try {
      fs.mkdirSync(path.join(packDir(c.id), 'images'), { recursive: true })
      writeJson(path.join(packDir(c.id), 'pack.json'), { format: skins.FORMAT, id: c.id, name: c.name, author: c.author, sheets: {}, maps: [], characters: [] })
    } catch (err) {
      return { ok: false, error: `建立失敗（${err.message}）` }
    }
    opts.changed()
    return openPack(c.id)
  })

  // 複製：整個資料夾複製成新的 id、換上新的名字；複製出來的先停用（不然同樣的地圖、角色會有兩份），做好了自己打開
  ipcMain.handle('editor:copy', (e, srcId, info) => {
    if (!owns(e) || typeof srcId !== 'string' || !skins.PACK_ID.test(srcId)) return { ok: false }
    const src = packDir(srcId)
    if (!fs.existsSync(path.join(src, 'pack.json'))) return { ok: false, error: '找不到要複製的造型包' }
    const c = checkNew(info)
    if (c.error) return { ok: false, error: c.error }
    if (!confirmDiscard('換編複製出來的造型包')) return { ok: false, canceled: true }
    // 正在編、還沒存的是原本那份的話，複製的是存檔裡的樣子（上面已經問過要不要丟掉）
    const dst = packDir(c.id)
    try {
      fs.cpSync(src, dst, { recursive: true, filter: (p) => !fs.lstatSync(p).isSymbolicLink() })
      const raw = readPack(dst)
      raw.id = c.id
      raw.name = c.name
      writeJson(path.join(dst, 'pack.json'), raw)
    } catch (err) {
      try { fs.rmSync(dst, { recursive: true, force: true }) } catch (_) { /* 清不掉就算了 */ }
      return { ok: false, error: `複製失敗（${err.message}）` }
    }
    opts.disablePack(c.id)
    opts.changed()
    return openPack(c.id)
  })

  // 匯出：把 skins 裡的造型包複製到選的地方（分享給別人、自己留一份備份）
  // 匯出：存成一個 .pawpack（內容是 zip），可以直接傳給別人匯入；存的是磁碟上的，還沒儲存的修改不算。存好不打開檔案總管（使用者要的），畫面上寫存到哪裡
  ipcMain.handle('editor:export', async (e, id) => {
    if (!owns(e) || typeof id !== 'string' || !skins.PACK_ID.test(id) || !fs.existsSync(packDir(id))) return { ok: false }
    const res = await dialog.showSaveDialog(parent(), {
      title: `把「${id}」存成一個造型包檔案`,
      defaultPath: path.join(app.getPath('documents'), `${id}${skins.PACK_EXT}`),
      filters: [{ name: '爪印造型包', extensions: ['pawpack'] }],
    })
    if (res.canceled || !res.filePath) return { ok: false, canceled: true }
    let file = res.filePath
    if (path.extname(file).toLowerCase() !== skins.PACK_EXT) file += skins.PACK_EXT
    if (path.resolve(file).toLowerCase().startsWith(path.resolve(skinsRoot()).toLowerCase() + path.sep)) return { ok: false, error: '要存到 Pawformance 的造型包資料夾外面' }
    // 副檔名是自己補上的時候，存檔視窗沒問過要不要覆蓋，這裡補問一次
    if (file !== res.filePath && fs.existsSync(file)) {
      const ask = await dialog.showMessageBox(parent(), {
        type: 'question',
        title: '覆蓋檔案',
        message: `「${path.basename(file)}」已經有了，要換掉嗎？`,
        buttons: ['換掉', '取消'],
        defaultId: 1,
        cancelId: 1,
      })
      if (ask.response !== 0) return { ok: false, canceled: true }
    }
    const r = skins.exportPackFile(id, opts.userData(), file)
    return r
  })

  // 儲存：整份 pack.json 寫回去（先寫暫存檔再換名字，寫到一半失敗不會弄壞原本的），存完檢查一次；重新啟動才生效
  ipcMain.handle('editor:save', (e, raw) => {
    if (!owns(e) || !dir || !raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false }
    if (raw.id !== editId()) return { ok: false, error: `id 要是「${editId()}」（跟資料夾名稱一樣），要換 id 請用複製` }
    const json = JSON.stringify(raw, null, 2) + '\n'
    if (Buffer.byteLength(json) > skins.LIMITS.packJson) return { ok: false, error: 'pack.json 太大了（上限 1 MB）' }
    // 內容跟檔案裡的一樣（沒改什麼就按儲存）：不用寫，只重新檢查一次，也不用重新啟動
    let same = false
    // 比內容不比文字（手寫的、別的程式寫的 pack.json 縮排、換行可能不一樣）
    try { same = JSON.stringify(readPack(dir), null, 2) + '\n' === json } catch (_) { /* 讀不到就照樣寫 */ }
    if (same) {
      dirty = false
      return { ok: true, unchanged: true, check: check() }
    }
    try {
      writeJson(path.join(dir, 'pack.json'), raw)
    } catch (err) {
      try { fs.rmSync(path.join(dir, 'pack.json.tmp'), { force: true }) } catch (_) { /* 清不掉就算了 */ }
      return { ok: false, error: `存檔失敗（${err.message}）` }
    }
    dirty = false
    opts.changed()
    return { ok: true, check: check() }
  })

  // 邊改邊檢查：畫面上還沒存的內容照匯入的規則檢查一次（圖片照樣讀資料夾裡的），回傳每個問題在哪一欄
  ipcMain.handle('editor:check', (e, raw) => {
    if (!owns(e) || !dir || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    if (Buffer.byteLength(JSON.stringify(raw)) > skins.LIMITS.packJson) return { ok: false, problems: [{ path: '', msg: 'pack.json 太大了（上限 1 MB）' }], warnings: [] }
    try {
      const r = skins.validatePack(dir, { raw, maxErrors: 300, paths: true })
      return { ok: r.ok, problems: r.problems, warnings: r.warnings }
    } catch (err) {
      return { ok: false, problems: [{ path: '', msg: `檢查失敗（${err.message}）` }], warnings: [] }
    }
  })

  ipcMain.on('editor:dirty', (e, v) => {
    if (owns(e)) dirty = !!v
  })

  // 讀資料夾裡的一張圖（給畫面畫）：sprite sheet 是 PNG，背景圖也可以是 JPG
  ipcMain.handle('editor:image', (e, file) => {
    if (!owns(e)) return null
    const abs = insidePng(file, BG_EXTS)
    if (!abs) return { error: '找不到這張圖，或不在造型包的資料夾裡' }
    try {
      const c = checkImageFile(abs)
      return c.error ? c : { w: c.w, h: c.h, dataUrl: dataUrl(fs.readFileSync(abs), c.type) }
    } catch (err) {
      return { error: `讀不到（${err.message}）` }
    }
  })

  // 背景圖：images/backgrounds 裡有哪些（PNG、JPG），給「背景」分頁選
  ipcMain.handle('editor:list-backgrounds', (e) => {
    if (!owns(e) || !dir) return []
    try {
      return fs.readdirSync(path.join(dir, 'images', 'backgrounds'), { withFileTypes: true })
        .filter((f) => f.isFile() && BG_EXTS.includes(path.extname(f.name).toLowerCase()))
        .map((f) => `images/backgrounds/${f.name}`)
        .slice(0, skins.LIMITS.files)
    } catch (_) {
      return [] // 還沒有這個資料夾
    }
  })

  // 加一張背景圖：資料夾外面的複製進 images/backgrounds/（副檔名照實際的種類）
  ipcMain.handle('editor:add-background', async (e) => {
    if (!owns(e) || !dir) return { ok: false }
    const res = await dialog.showOpenDialog(parent(), {
      title: '選一張背景圖（PNG 或 JPG）',
      filters: [{ name: '圖片', extensions: ['png', 'jpg', 'jpeg'] }],
      properties: ['openFile'],
    })
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
    const src = res.filePaths[0]
    try {
      const c = checkImageFile(src)
      if (c.error) return { ok: false, error: c.error }
      const buf = fs.readFileSync(src)
      let file
      if (skins.insideFolder(dir, src)) file = rel(src)
      else {
        file = freeImagePath(dir, safeName(path.basename(src, path.extname(src)), 'background'), 'backgrounds', c.type === 'jpg' ? '.jpg' : '.png')
        fs.writeFileSync(path.join(dir, file), buf)
      }
      return { ok: true, file, w: c.w, h: c.h, dataUrl: dataUrl(buf, c.type) }
    } catch (err) {
      return { ok: false, error: `讀不到（${err.message}）` }
    }
  })

  // 加一張已經切好格子的圖：資料夾外面的複製進 images/類別/
  ipcMain.handle('editor:add-image', async (e, folder) => {
    if (!owns(e) || !dir) return { ok: false }
    const res = await dialog.showOpenDialog(parent(), {
      title: '選一張 sprite sheet（PNG）',
      filters: [{ name: 'PNG 圖片', extensions: ['png'] }],
      properties: ['openFile'],
    })
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
    const src = res.filePaths[0]
    try {
      const buf = fs.readFileSync(src)
      const c = checkPng(buf)
      if (c.error) return { ok: false, error: c.error }
      let file
      if (skins.insideFolder(dir, src)) file = rel(src)
      else {
        file = freeImagePath(dir, safeName(path.basename(src)), folder)
        fs.writeFileSync(path.join(dir, file), buf)
      }
      return { ok: true, file, name: safeName(path.basename(src)), w: c.w, h: c.h, dataUrl: dataUrl(buf) }
    } catch (err) {
      return { ok: false, error: `讀不到（${err.message}）` }
    }
  })

  // 拼圖：選好幾張單格的圖（畫面那邊拼好再用 editor:write-image 存）
  ipcMain.handle('editor:pick-frames', async (e) => {
    if (!owns(e) || !dir) return { ok: false }
    const res = await dialog.showOpenDialog(parent(), {
      title: '選要拼在一起的圖（可以選很多張，照檔名排）',
      filters: [{ name: 'PNG 圖片', extensions: ['png'] }],
      properties: ['openFile', 'multiSelections'],
    })
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
    if (res.filePaths.length > MAX_PICK) return { ok: false, error: `一次最多 ${MAX_PICK} 張` }
    const files = res.filePaths.slice().sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'en', { numeric: true }))
    const out = []
    const bad = []
    for (const f of files) {
      try {
        const buf = fs.readFileSync(f)
        const c = checkPng(buf)
        if (c.error) bad.push(`${path.basename(f)}：${c.error}`)
        else out.push({ name: path.basename(f), w: c.w, h: c.h, dataUrl: dataUrl(buf) })
      } catch (err) {
        bad.push(`${path.basename(f)}：讀不到（${err.message}）`)
      }
    }
    return { ok: true, frames: out, bad, base: safeName(path.basename(files[0]).replace(/[-_ ]*\d+\.png$/i, ''), 'frames') }
  })

  // 存一張畫面那邊做好的圖（拼圖的結果）到 images/類別/
  ipcMain.handle('editor:write-image', (e, name, url, folder) => {
    if (!owns(e) || !dir || typeof url !== 'string' || !url.startsWith('data:image/png;base64,')) return { ok: false }
    const buf = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64')
    const c = checkPng(buf)
    if (c.error) return { ok: false, error: c.error }
    try {
      const file = freeImagePath(dir, safeName(name, 'frames'), folder)
      fs.writeFileSync(path.join(dir, file), buf)
      return { ok: true, file, w: c.w, h: c.h }
    } catch (err) {
      return { ok: false, error: `存不了（${err.message}）` }
    }
  })

  // 把一張圖移到別的類別資料夾：檔案搬過去，磁碟上的 pack.json 裡用到它的也一起改
  // （畫面那邊記憶體裡的也會改，所以沒存的修改不會不見，存不存檔圖都找得到）
  ipcMain.handle('editor:move-image', (e, file, folder) => {
    if (!owns(e) || !dir || !FOLDERS.includes(folder)) return { ok: false }
    const abs = insidePng(file)
    if (!abs) return { ok: false, error: '找不到這張圖' }
    try {
      const target = freeImagePath(dir, path.basename(abs, path.extname(abs)), folder)
      skins.renameRetry(abs, path.join(dir, target))
      try {
        const raw = readPack(dir)
        let n = 0
        for (const sh of Object.values(raw.sheets || {})) {
          if (sh && typeof sh === 'object' && typeof sh.file === 'string' && path.resolve(dir, sh.file) === abs) {
            sh.file = target
            n++
          }
        }
        if (n) writeJson(path.join(dir, 'pack.json'), raw)
      } catch (_) { /* pack.json 讀不懂的話只搬檔案，畫面那邊存檔時會寫上新的路徑 */ }
      opts.changed()
      return { ok: true, file: target }
    } catch (err) {
      return { ok: false, error: `搬不了（${err.message}）` }
    }
  })

  ipcMain.on('editor:show-folder', (e) => {
    if (owns(e) && dir) shell.openPath(dir)
  })

  ipcMain.on('editor:titlebar', (e, theme) => {
    if (owns(e)) applyTitleBar(theme)
  })

  // ---------------------------------------------------------------- 管理：裝好的造型包、原本的地圖和角色

  ipcMain.handle('skins:state', (e) => (owns(e) ? opts.state() : null))
  // 開關原本的角色、地圖，啟用停用造型包：跟設定視窗一樣走 applySettings（不合法的不會改）
  ipcMain.handle('skins:update', (e, patch) => {
    if (!owns(e) || !patch || typeof patch !== 'object') return null
    const allowed = {}
    for (const k of ['hiddenMascots', 'hiddenRegions', 'disabledPacks']) if (k in patch) allowed[k] = patch[k]
    return { ok: opts.update(allowed), state: opts.state() }
  })
  // 匯入：按鈕跳出選檔案的視窗；拖進視窗的直接給路徑（.pawpack、.zip、pack.json 或資料夾，skins.importPackPath 會再檢查）
  const doImport = async (file) => {
    const r = await opts.importSkin(win, file)
    if (r.ok && !r.same && r.id === editId()) closePack('匯入的造型包換掉了正在編的這一個')
    return { ...r, state: opts.state() }
  }
  ipcMain.handle('skins:import', (e) => (owns(e) ? doImport() : { ok: false }))
  ipcMain.handle('skins:import-path', (e, file) => {
    if (!owns(e) || typeof file !== 'string' || !path.isAbsolute(file)) return { ok: false }
    return doImport(file)
  })
  ipcMain.handle('skins:remove', async (e, id) => {
    if (!owns(e) || typeof id !== 'string') return { ok: false }
    if (id === editId() && !confirmDiscard('刪掉正在編的造型包')) return { ok: false, canceled: true }
    const r = await opts.removeSkin(id, win)
    if (r.ok && id === editId()) closePack('正在編的造型包刪掉了')
    return { ...r, state: opts.state() }
  })
  // 範例造型包：裝進來（同匯入）、匯出到資料夾
  ipcMain.handle('skins:example-install', async (e) => {
    if (!owns(e)) return { ok: false }
    const r = await opts.installExample(win)
    if (r.ok && r.id === editId()) closePack('範例造型包重新裝過了')
    return { ...r, state: opts.state() }
  })
  ipcMain.handle('skins:example-export', (e) => (owns(e) ? opts.exportExample(win) : { ok: false }))

  ipcMain.on('skins:folder', (e) => {
    if (owns(e)) opts.openSkinsFolder()
  })
  ipcMain.on('skins:relaunch', (e) => {
    if (!owns(e)) return
    if (dirty && !confirmDiscard('重新啟動')) return
    dirty = false
    opts.relaunch()
  })

  return {
    open,
    window: () => (win && !win.isDestroyed() ? win : null),
    /** 設定改了（設定視窗、別的地方）：造型包視窗開著的話跟著更新。 */
    pushState() {
      if (win && !win.isDestroyed()) win.webContents.send('skins:state', opts.state())
    },
    /** 開發時用：不用點選就在編輯器打開 skins 裡的某個造型包。 */
    devOpen(id) {
      const r = openPack(id)
      if (r.ok && win && !win.isDestroyed()) win.webContents.send('editor:opened', r)
      return r
    },
  }
}

module.exports = { createSkinEditor, safeName }
