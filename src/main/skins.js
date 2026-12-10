'use strict'

/**
 * 造型包（設計見 docs/skins.md）：讀取、檢查、匯入、刪除、讀圖。
 *
 * 造型包是一個資料夾：pack.json 加上圖片。裝好的放在 %APPDATA%\Pawformance\skins\<造型包 id>\。
 * pack.json 是不可信任的資料：每一欄都檢查型別和長度，圖片只能是造型包資料夾裡面的 PNG（背景圖也收 JPG），
 * 尺寸和檔案大小有上限；讀不懂的整包不載入（設定視窗會列出哪裡不對），不會讓程式掛掉。
 *
 * 檢查過的造型包整理成固定的格式（normalize），所有 id 都加上「造型包 id:」，
 * 主程序和冒險視窗都用 rpg-data.js 的 addPack 把它加進清單。
 */

const fs = require('fs')
const path = require('path')
const zip = require('./zip')

const FORMAT = 1
const LIMITS = {
  packJson: 1024 * 1024,      // pack.json 1 MB
  imageBytes: 8 * 1024 * 1024, // 每張圖 8 MB
  imageSide: 4096,             // 每張圖 4096 × 4096 px
  packBytes: 50 * 1024 * 1024, // 整個造型包 50 MB
  files: 500,
  maps: 10,
  characters: 20,
  sheets: 200,
  enemiesPerLayer: 5,
  layersMin: 3,                // 一張地圖幾層（原本的地圖是 5 層）
  layersMax: 10,
  treasuresPerLayer: 4,        // 每層 1～4 個收藏品
  framesPerAnim: 64,
  variants: 8,                 // 一個動作最多幾個版本（隨機挑一個播）
}
const LAYERS = 5 // 裝備、飾品的名字和圖示固定 5 個（照深度對到每一層）
// 收藏品的稀有度：可以寫 0～3 或英文
const RARITY_KEYS = ['common', 'rare', 'epic', 'legendary']
const BASES = ['sky', 'land', 'water']
const PACK_ID = /^[a-z0-9][a-z0-9-]{0,31}$/
const LOCAL_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/
const HEX = /^#[0-9a-fA-F]{6}$/
// 角色可以給的動作（docs/skins.md「桌面上的造型包角色」和冒險視窗的戰鬥）
const CHAR_ANIMS = ['idle', 'walk', 'run', 'sleep', 'held', 'fall', 'startle', 'dizzy', 'faint', 'type', 'pounce',
  'climb', 'hang', 'sit', 'fly', 'takeoff', 'land', 'swim', 'leap', 'attack', 'hit']
const ENEMY_ANIMS = ['idle', 'walk', 'hit', 'die', 'attack']
// 專屬裝備固定多給的數值、護身的主要數值可以選哪些（同 rpg-data.js 原本的吉祥物）
const SIG_STATS = ['atkP', 'defP', 'hpP', 'spdP', 'crit', 'critDmg', 'eva', 'dig', 'luck', 'regen']
const ARMOR_MAIN = ['hp', 'def']

// 能力值：Lv.1 一開始有 8 點（同 rpg/formulas.js 的 apTotal(1)）
const AP_KEYS = ['str', 'dex', 'int', 'luk']
const AP_START = 8

/** 照比例換成剛好 8 點（最大餘數法：先取整數部分，剩下的給小數部分最大的）。 */
function apToStart(w) {
  const sum = AP_KEYS.reduce((n, k) => n + w[k], 0)
  const exact = AP_KEYS.map((k) => (w[k] / sum) * AP_START)
  const out = exact.map(Math.floor)
  let left = AP_START - out.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) {
    if (left <= 0) break
    out[i]++
    left--
  }
  return Object.fromEntries(AP_KEYS.map((k, i) => [k, out[i]]))
}

function skinsDir(userData) {
  return path.join(userData, 'skins')
}

/**
 * file 真的在 root 資料夾裡面：除了看路徑的文字，也照實際位置（realpath）看，
 * 資料夾裡放了捷徑（symlink、junction）指到外面的也算在外面。
 */
function insideFolder(root, file) {
  try {
    const r = fs.realpathSync(root)
    return fs.realpathSync(file).startsWith(r + path.sep)
  } catch (_) {
    return false
  }
}

/** PNG 的寬高（讀檔頭的 IHDR），不是 PNG 就回傳 null。 */
function pngSize(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(24)
    if (fs.readSync(fd, head, 0, 24, 0) < 24) return null
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (!sig.every((b, i) => head[i] === b) || head.toString('ascii', 12, 16) !== 'IHDR') return null
    return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) }
  } catch (_) {
    return null
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/**
 * JPG 的寬高：從頭一段一段跳過標記，找到 SOF（記著圖片大小的那段）。
 * 每次只讀標記的幾個 byte，不用把整張圖讀進來（編輯器邊改邊檢查會一直叫）。不是 JPG 就回傳 null。
 */
function jpgSize(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const buf = Buffer.alloc(9)
    const read = (pos, n) => fs.readSync(fd, buf, 0, n, pos) === n
    if (!read(0, 2) || buf[0] !== 0xff || buf[1] !== 0xd8) return null
    let pos = 2
    for (let guard = 0; guard < 10000 && pos + 4 <= size; guard++) {
      if (!read(pos, 2) || buf[0] !== 0xff) return null
      const m = buf[1]
      if (m === 0xff) { pos++; continue } // 填充用的 0xFF
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { pos += 2; continue } // 沒有長度的標記
      if (m === 0xd9 || m === 0xda) return null // 圖結束或開始放圖片資料了，還沒看到大小
      if (!read(pos, 9)) return null
      const len = buf.readUInt16BE(2)
      // SOF0～SOF15（C4 是霍夫曼表、C8 保留、CC 是算術編碼表，不是 SOF）
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(7), h: buf.readUInt16BE(5) }
      if (len < 2) return null
      pos += 2 + len
    }
    return null
  } catch (_) {
    return null
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/** PNG 或 JPG 的寬高和種類（照檔案內容看，不看副檔名），都不是就回傳 null。 */
function imageSize(file) {
  const png = pngSize(file)
  if (png) return { ...png, type: 'png' }
  const jpg = jpgSize(file)
  return jpg ? { ...jpg, type: 'jpg' } : null
}

/**
 * 資料夾裡所有檔案的總大小和數量（不跟著捷徑走）。超過檔案數上限就整個停下來不再數
 * （原本只停掉目前那一層，其他資料夾還會繼續數，選錯一個很大的資料夾會掃很久）。
 */
function folderSize(dir) {
  let bytes = 0
  let files = 0
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (files > LIMITS.files) return
      if (e.isSymbolicLink()) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) {
        bytes += fs.statSync(p).size
        files++
      }
    }
  }
  walk(dir)
  return { bytes, files }
}

/**
 * 檢查一個造型包資料夾。回傳 { ok, pack（整理好的）, errors, warnings, info }。
 * info 是設定視窗列表用的：名字、作者、幾張地圖、幾個角色、多大。
 * 編輯器邊改邊檢查用 opts：raw 是還沒存的 pack.json 內容（圖片照樣讀資料夾裡的），maxErrors 是最多列幾個錯誤，
 * paths 是 true 的話另外回傳 problems: [{ path, msg }]（哪一欄、什麼問題，編輯器拿來標欄位）。
 */
function validatePack(dir, opts = {}) {
  const errors = []
  const warnings = []
  const problems = []
  const maxErrors = opts.maxErrors || 30
  const err = (where, msg) => {
    if (errors.length < maxErrors) {
      errors.push(where ? `${where}：${msg}` : msg)
      problems.push({ path: where || '', msg })
    }
  }
  const result = (pack, info) => ({ ok: !errors.length && !!pack, pack: errors.length ? null : pack, errors, warnings, info, ...(opts.paths ? { problems } : {}) })

  let raw = opts.raw
  const jsonPath = path.join(dir, 'pack.json')
  if (!raw) try {
    const st = fs.statSync(jsonPath)
    if (st.size > LIMITS.packJson) {
      err('pack.json', `太大了（${Math.round(st.size / 1024)} KB，上限 1 MB）`)
      return result(null, {})
    }
    raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8').replace(/^﻿/, ''))
  } catch (e) {
    err('pack.json', e.code === 'ENOENT' ? '找不到（造型包資料夾裡要有 pack.json）' : `讀不懂（${e.message}）`)
    return result(null, {})
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    err('pack.json', '內容要是一個物件 { … }')
    return result(null, {})
  }

  // ---- 小工具
  const text = (v, where, max, { required = false, fallback = '' } = {}) => {
    if (v === undefined || v === null || v === '') {
      if (required) err(where, '一定要填')
      return fallback
    }
    if (typeof v !== 'string') {
      err(where, '要是文字')
      return fallback
    }
    // 拿掉控制字元，保留一般的換行
    const t = v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim()
    if (t.length > max) {
      err(where, `太長了（${t.length} 個字，上限 ${max}）`)
      return t.slice(0, max)
    }
    if (required && !t) err(where, '一定要填')
    return t
  }
  const int = (v, where, min, max, fallback) => {
    if (v === undefined) return fallback
    if (!Number.isInteger(v) || v < min || v > max) {
      err(where, `要是 ${min}～${max} 的整數`)
      return fallback
    }
    return v
  }
  const localId = (v, where, used) => {
    if (typeof v !== 'string' || !LOCAL_ID.test(v)) {
      err(where, 'id 只能用小寫英文、數字、- 和 _（最多 40 個字，第一個字是英文或數字）')
      return null
    }
    if (used) {
      if (used.has(v)) err(where, `id「${v}」重複了`)
      used.add(v)
    }
    return v
  }
  const list = (v, where, min, max) => {
    if (!Array.isArray(v)) {
      err(where, '要是清單 [ … ]')
      return []
    }
    if (v.length < min || v.length > max) err(where, min === max ? `要剛好 ${min} 個` : `要 ${min}～${max} 個`)
    return v.slice(0, max)
  }

  // ---- 基本資料
  const id = raw.id
  if (typeof id !== 'string' || !PACK_ID.test(id)) {
    err('id', '只能用小寫英文、數字和 -（最多 32 個字，第一個字是英文或數字）')
    return result(null, {})
  }
  if (raw.format !== FORMAT) err('format', `要是 ${FORMAT}（目前只看得懂第 ${FORMAT} 版）`)
  const name = text(raw.name, 'name', 30, { required: true, fallback: id })
  const author = text(raw.author, 'author', 30)
  const info = { id, name, author, maps: 0, characters: 0 }
  try {
    const sz = folderSize(dir)
    info.bytes = sz.bytes
    if (sz.files > LIMITS.files) err('', `檔案太多了（上限 ${LIMITS.files} 個）`)
    if (sz.bytes > LIMITS.packBytes) err('', `整個造型包太大了（${(sz.bytes / 1048576).toFixed(1)} MB，上限 50 MB）`)
  } catch (e) {
    err('', `讀不到資料夾（${e.message}）`)
  }

  // ---- sheet：每張圖切成一樣大的格子
  const sheets = {}
  const rawSheets = raw.sheets && typeof raw.sheets === 'object' && !Array.isArray(raw.sheets) ? raw.sheets : null
  if (!rawSheets) err('sheets', '要有 sheets { 名字: { file, frameW, frameH } }')
  const root = path.resolve(dir)
  /**
   * 檢查一張圖：在造型包資料夾裡（含捷徑）、是一般檔案、大小和尺寸在上限內。
   * jpg 是 true 的話也收 JPG（背景圖），不然只收 PNG（sprite sheet 要透明）。
   * 沒問題回傳 { file（相對路徑）, w, h, type }，有問題記錯誤、回傳 null。
   */
  const imageAt = (rel, where, { jpg = false } = {}) => {
    const file = path.resolve(root, rel)
    if (!file.startsWith(root + path.sep)) {
      err(where, '圖片要放在造型包的資料夾裡面')
      return null
    }
    const ext = path.extname(file).toLowerCase()
    if (!(ext === '.png' || (jpg && (ext === '.jpg' || ext === '.jpeg')))) {
      err(where, jpg ? '只支援 PNG 和 JPG' : '目前只支援 PNG')
      return null
    }
    let st
    try {
      st = fs.lstatSync(file)
    } catch (_) {
      err(where, `找不到「${rel}」`)
      return null
    }
    if (!st.isFile()) {
      err(where, '不是一般的檔案')
      return null
    }
    if (!insideFolder(root, file)) {
      err(where, '圖片要放在造型包的資料夾裡面（不能透過捷徑放在別的地方）')
      return null
    }
    if (st.size > LIMITS.imageBytes) {
      err(where, `圖片太大了（${(st.size / 1048576).toFixed(1)} MB，上限 8 MB）`)
      return null
    }
    const size = jpg ? imageSize(file) : pngSize(file)
    if (!size) {
      err(where, jpg ? '不是 PNG 或 JPG 圖片，或檔案壞掉了' : '不是 PNG 圖片，或檔案壞掉了')
      return null
    }
    if (size.w > LIMITS.imageSide || size.h > LIMITS.imageSide || !size.w || !size.h) {
      err(where, `圖片太大了（${size.w}×${size.h}，上限 4096×4096）`)
      return null
    }
    return { file: path.relative(root, file), w: size.w, h: size.h, type: size.type || 'png' }
  }
  for (const [sid, sh] of Object.entries(rawSheets || {}).slice(0, LIMITS.sheets)) {
    const where = `sheets.${sid}`
    if (!localId(sid, where)) continue
    if (!sh || typeof sh !== 'object') {
      err(where, '格式不對')
      continue
    }
    if (typeof sh.file !== 'string' || !sh.file) {
      err(`${where}.file`, '要寫圖片的路徑（例如 images/hero.png）')
      continue
    }
    const size = imageAt(sh.file, `${where}.file`)
    if (!size) continue
    const frameW = int(sh.frameW, `${where}.frameW`, 1, size.w, size.w)
    const frameH = int(sh.frameH, `${where}.frameH`, 1, size.h, size.h)
    const cols = Math.floor(size.w / frameW)
    const rows = Math.floor(size.h / frameH)
    sheets[sid] = {
      file: size.file,
      w: size.w,
      h: size.h,
      frameW,
      frameH,
      cols,
      count: cols * rows,
      faceLeft: sh.faceLeft === true,
      anchorY: int(sh.anchorY, `${where}.anchorY`, 0, frameH, 0),
    }
  }

  // ---- 動畫、圖示
  const anim = (v, where) => {
    if (!v || typeof v !== 'object') {
      err(where, '要寫 { sheet, from, count } 或 { sheet, frames: [ … ] }')
      return null
    }
    const sh = sheets[v.sheet]
    if (!sh) {
      err(where, `找不到 sheet「${v.sheet}」`)
      return null
    }
    let frames
    if (Array.isArray(v.frames)) frames = v.frames
    else {
      const from = Number.isInteger(v.from) ? v.from : 0
      const count = Number.isInteger(v.count) ? v.count : 1
      frames = Array.from({ length: Math.max(0, Math.min(count, LIMITS.framesPerAnim)) }, (_, i) => from + i)
    }
    if (!frames.length || frames.length > LIMITS.framesPerAnim) {
      err(where, `要有 1～${LIMITS.framesPerAnim} 格`)
      return null
    }
    if (!frames.every((f) => Number.isInteger(f) && f >= 0 && f < sh.count)) {
      err(where, `格子編號要是 0～${sh.count - 1}（這張圖切出來有 ${sh.count} 格）`)
      return null
    }
    const fps = v.fps === undefined ? 8 : v.fps
    if (typeof fps !== 'number' || !(fps >= 1 && fps <= 30)) err(`${where}.fps`, '要是 1～30')
    const out = { sheet: v.sheet, frames, fps: Math.max(1, Math.min(30, Number(fps) || 8)) }
    // 每一格各停幾毫秒（很多遊戲的動畫每格不一樣長）；有給的話蓋過 fps
    if (v.delays !== undefined) {
      if (!Array.isArray(v.delays) || v.delays.length !== frames.length || !v.delays.every((d) => Number.isInteger(d) && d >= 10 && d <= 5000)) {
        err(`${where}.delays`, `要跟格子一樣多（${frames.length} 個），每個是 10～5000 的整數（毫秒）`)
      } else out.delays = v.delays.slice()
    }
    return out
  }
  const icon = (v, where) => {
    if (v === undefined || v === null) return null
    if (!v || typeof v !== 'object' || !sheets[v.sheet]) {
      err(where, `找不到 sheet「${v && v.sheet}」`)
      return null
    }
    const f = Number.isInteger(v.frame) ? v.frame : Array.isArray(v.frames) ? v.frames[0] : 0
    if (!Number.isInteger(f) || f < 0 || f >= sheets[v.sheet].count) {
      err(where, `格子編號要是 0～${sheets[v.sheet].count - 1}`)
      return null
    }
    return { sheet: v.sheet, frame: f }
  }
  const anims = (v, where, allowed, required) => {
    const out = {}
    if (!v || typeof v !== 'object') {
      err(where, `要有動作 { ${required.join(', ')} }`)
      return out
    }
    for (const k of required) if (!v[k]) err(`${where}.${k}`, '一定要有')
    for (const [k, a] of Object.entries(v)) {
      if (!allowed.includes(k)) {
        warnings.push(`${where}.${k}：不認得的動作，略過（可以用的：${allowed.join('、')}）`)
        continue
      }
      // 好幾個版本（清單）：第一個當主要的，其他的放在 alts，播的時候隨機挑一個
      if (Array.isArray(a)) {
        if (!a.length || a.length > LIMITS.variants) {
          err(`${where}.${k}`, `版本要 1～${LIMITS.variants} 個`)
          continue
        }
        const list = a.map((x, i) => anim(x, `${where}.${k}[${i}]`))
        if (list.some((x) => !x)) continue
        out[k] = list.length > 1 ? { ...list[0], alts: list.slice(1) } : list[0]
        continue
      }
      const n = anim(a, `${where}.${k}`)
      if (n) out[k] = n
    }
    return out
  }
  const scale = (v, where) => {
    if (v === undefined) return 1
    if (typeof v !== 'number' || !(v >= 0.3 && v <= 3)) {
      err(where, '要是 0.3～3')
      return 1
    }
    return v
  }

  /**
   * 背景圖：寫路徑，或 { file, crop: [x, y, 寬, 高] }（只用圖上的這一塊）。
   * 收 PNG 和 JPG（只讀檔頭，同一張圖用在好幾層也是每一欄各檢查，錯誤標在用到它的每一欄）。
   * 整理成 { file, crop }，crop 沒寫是 null（畫的時候用整張）；用到的圖記在 bgFiles，主程序只給讀這些。
   */
  const bgFiles = new Set()
  const background = (v, where) => {
    if (v === undefined || v === null || v === '') return null
    const obj = typeof v === 'object' && !Array.isArray(v)
    if (typeof v !== 'string' && !obj) {
      err(where, '要寫圖片的路徑（例如 images/backgrounds/forest.png），或 { "file": "…", "crop": [x, y, 寬, 高] }')
      return null
    }
    const rel = obj ? v.file : v
    const fw = obj ? `${where}.file` : where
    if (typeof rel !== 'string' || !rel) {
      err(fw, '要寫圖片的路徑（例如 images/backgrounds/forest.png）')
      return null
    }
    const size = imageAt(rel, fw, { jpg: true })
    if (!size) return null
    let crop = null
    if (obj && v.crop !== undefined) {
      const c = v.crop
      const okNums = Array.isArray(c) && c.length === 4 && c.every((n) => Number.isInteger(n)) && c[0] >= 0 && c[1] >= 0 && c[2] >= 1 && c[3] >= 1
      if (!okNums || c[0] + c[2] > size.w || c[1] + c[3] > size.h) {
        err(`${where}.crop`, `要是 [x, y, 寬, 高] 4 個整數，框要在圖裡面（這張圖 ${size.w}×${size.h}）`)
        return null
      }
      crop = c.slice()
    }
    bgFiles.add(size.file)
    return { file: size.file, crop, w: size.w, h: size.h }
  }

  // ---- 地圖
  const enemyIds = new Set()
  const treasureIds = new Set()
  const mapIds = new Set()
  const gid = (local) => `${id}:${local}`
  const maps = list(raw.maps, 'maps', 1, LIMITS.maps).map((m, mi) => {
    const where = `maps[${mi}]`
    if (!m || typeof m !== 'object') {
      err(where, '格式不對')
      return null
    }
    const lid = localId(m.id, `${where}.id`, mapIds)
    const mname = text(m.name, `${where}.name`, 12, { required: true })
    const base = BASES.includes(m.base) ? m.base : (err(`${where}.base`, '要是 sky（天空）、land（大地）或 water（水域）'), 'land')
    const colors = m.colors === undefined ? null
      : Array.isArray(m.colors) && m.colors.length === 3 && m.colors.every((c) => typeof c === 'string' && HEX.test(c)) ? m.colors
        : (err(`${where}.colors`, '要是 3 個顏色，例如 ["#cfe8b0", "#f4fbe9", "#8cbf5e"]'), null)
    const mats = m.materials || {}
    const mat = (k, label) => ({
      name: text((mats[k] || {}).name, `${where}.materials.${k}.name`, 12, { required: true, fallback: label }),
      icon: icon((mats[k] || {}).icon, `${where}.materials.${k}.icon`),
    })
    let accNames = Array.from({ length: LAYERS }, (_, i) => `${mname}飾品 ${i + 1}`)
    if (m.accNames !== undefined) accNames = list(m.accNames, `${where}.accNames`, LAYERS, LAYERS).map((n, i) => text(n, `${where}.accNames[${i}]`, 16, { required: true, fallback: accNames[i] }))
    const accIcons = m.accIcons === undefined ? null : list(m.accIcons, `${where}.accIcons`, LAYERS, LAYERS).map((v, i) => icon(v, `${where}.accIcons[${i}]`))
    const foe = (e, w) => {
      if (!e || typeof e !== 'object') {
        err(w, '格式不對')
        return null
      }
      const eid = localId(e.id, `${w}.id`, enemyIds)
      return {
        id: gid(eid),
        name: text(e.name, `${w}.name`, 16, { required: true }),
        fact: text(e.fact, `${w}.fact`, 200),
        anims: anims(e.anims, `${w}.anims`, ENEMY_ANIMS, ['idle']),
        size: scale(e.scale, `${w}.scale`),
      }
    }
    // rarity：沒寫的話照順序（第 1 個普通、第 2 個稀有、第 3 個史詩、第 4 個傳說）；困難限定的固定是傳說
    const treasure = (t, w, order) => {
      if (!t || typeof t !== 'object') {
        err(w, '格式不對')
        return null
      }
      const tid = localId(t.id, `${w}.id`, treasureIds)
      let rarity = order
      if (t.rarity !== undefined && order !== null) {
        rarity = Number.isInteger(t.rarity) && t.rarity >= 0 && t.rarity <= 3 ? t.rarity : RARITY_KEYS.indexOf(t.rarity)
        if (rarity < 0) {
          err(`${w}.rarity`, `要是 ${RARITY_KEYS.join('、')}（普通、稀有、史詩、傳說）`)
          rarity = order
        }
      }
      return { id: gid(tid), name: text(t.name, `${w}.name`, 16, { required: true }), fact: text(t.fact, `${w}.fact`, 200), icon: icon(t.icon, `${w}.icon`), rarity: rarity === null ? 3 : rarity }
    }
    const layers = list(m.layers, `${where}.layers`, LIMITS.layersMin, LIMITS.layersMax).map((L, li) => {
      const w = `${where}.layers[${li}]`
      if (!L || typeof L !== 'object') {
        err(w, '格式不對')
        return null
      }
      return {
        name: text(L.name, `${w}.name`, 16, { required: true }),
        enemies: list(L.enemies, `${w}.enemies`, 1, LIMITS.enemiesPerLayer).map((e, ei) => foe(e, `${w}.enemies[${ei}]`)),
        boss: foe(L.boss, `${w}.boss`),
        treasures: list(L.treasures, `${w}.treasures`, 1, LIMITS.treasuresPerLayer).map((t, ti) => treasure(t, `${w}.treasures[${ti}]`, Math.min(3, ti))),
        hard: L.hard === undefined ? null : treasure(L.hard, `${w}.hard`, null),
        background: background(L.background, `${w}.background`),
      }
    })
    return {
      id: gid(lid),
      localId: lid,
      name: mname,
      base,
      intro: text(m.intro, `${where}.intro`, 200),
      series: text(m.series, `${where}.series`, 12, { fallback: `${mname}飾品` }) || `${mname}飾品`,
      colors,
      background: background(m.background, `${where}.background`),
      materials: { common: mat('common', `${mname}的材料`), rare: mat('rare', `${mname}的稀有材料`) },
      accNames,
      accIcons,
      layers,
    }
  })

  // ---- 角色
  const charIds = new Set()
  const characters = (raw.characters === undefined ? [] : list(raw.characters, 'characters', 0, LIMITS.characters)).map((c, ci) => {
    const where = `characters[${ci}]`
    if (!c || typeof c !== 'object') {
      err(where, '格式不對')
      return null
    }
    const cid = localId(c.id, `${where}.id`, charIds)
    const cname = text(c.name, `${where}.name`, 12, { required: true })
    if (!mapIds.has(c.map)) err(`${where}.map`, `找不到地圖「${c.map}」（要是這個造型包 maps 裡的 id）`)
    const a = anims(c.anims, `${where}.anims`, CHAR_ANIMS, ['idle', 'walk'])
    const move = c.move === undefined ? (a.fly ? 'fly' : a.swim ? 'swim' : 'walk')
      : ['walk', 'fly', 'swim'].includes(c.move) ? c.move : (err(`${where}.move`, '要是 walk、fly 或 swim'), 'walk')
    if (move === 'fly' && !a.fly) err(`${where}.move`, '飛的角色要有 fly 動作')
    if (move === 'swim' && !a.swim) err(`${where}.move`, '游的角色要有 swim 動作')
    // aquatic：一直待在水裡、不上岸（像魚、海豚）；沒寫的話像綠蠵龜，會上岸用 walk 爬
    if (c.aquatic !== undefined && typeof c.aquatic !== 'boolean') err(`${where}.aquatic`, '要是 true 或 false')
    else if (c.aquatic && move !== 'swim') err(`${where}.aquatic`, '只有游的角色（move 是 swim）可以設 aquatic')
    // ap：Lv.1 的 8 點怎麼分（同原本的吉祥物，之後升級的點數玩家自己加；重新設定「照預設」時照這個比例分完）。
    // 舊的寫法是 0～100 的比重：照比例換成 8 點
    let ap = null
    if (c.ap !== undefined) {
      if (!c.ap || typeof c.ap !== 'object' || !AP_KEYS.every((k) => c.ap[k] === undefined || (Number.isInteger(c.ap[k]) && c.ap[k] >= 0 && c.ap[k] <= 100))) {
        err(`${where}.ap`, `要是 { str, dex, int, luk }：Lv.1 的 ${AP_START} 點怎麼分，加起來剛好 ${AP_START}`)
      } else {
        ap = { str: c.ap.str || 0, dex: c.ap.dex || 0, int: c.ap.int || 0, luk: c.ap.luk || 0 }
        const sum = AP_KEYS.reduce((n, k) => n + ap[k], 0)
        if (!sum) ap = null // 都是 0：平均分
        else if (sum !== AP_START) ap = apToStart(ap) // 不用提醒（使用者不要），照比例換好就好
      }
    }
    const gear = (g, kind, w) => {
      g = g || {}
      let names = Array.from({ length: LAYERS }, (_, i) => `${cname}的${kind === 'weapon' ? '武器' : '護身'} ${i + 1}`)
      if (g.names !== undefined) names = list(g.names, `${w}.names`, LAYERS, LAYERS).map((n, i) => text(n, `${w}.names[${i}]`, 16, { required: true, fallback: names[i] }))
      const icons = g.icons === undefined ? null : list(g.icons, `${w}.icons`, LAYERS, LAYERS).map((v, i) => icon(v, `${w}.icons[${i}]`))
      const sig = g.sig === undefined ? (kind === 'weapon' ? 'atkP' : null) : SIG_STATS.includes(g.sig) ? g.sig : (err(`${w}.sig`, `要是 ${SIG_STATS.join('、')} 其中一個`), null)
      const out = { names, icons, sig }
      if (kind === 'armor') out.main = g.main === undefined ? 'hp' : ARMOR_MAIN.includes(g.main) ? g.main : (err(`${w}.main`, '要是 hp 或 def'), 'hp')
      return out
    }
    return {
      id: gid(cid),
      name: cname,
      map: gid(c.map),
      trait: text(c.trait, `${where}.trait`, 60),
      size: int(c.size, `${where}.size`, 24, 256, 64),
      move,
      aquatic: move === 'swim' && c.aquatic === true,
      ap,
      anims: a,
      weapon: gear(c.weapon, 'weapon', `${where}.weapon`),
      armor: gear(c.armor, 'armor', `${where}.armor`),
    }
  })
  for (const m of maps) {
    if (m && !characters.some((c) => c && c.map === m.id)) warnings.push(`地圖「${m.name}」沒有角色：只有這張地圖的角色進得去，所以打不到這張地圖`)
  }
  info.maps = maps.length
  info.characters = characters.length
  if (errors.length) return result(null, info)
  return result({ format: FORMAT, id, name, author, sheets, maps, characters, backgrounds: [...bgFiles] }, info)
}

/**
 * 讀所有裝好的造型包。disabled 是設定裡停用的造型包 id。
 * 回傳 { list: 設定視窗列表用的, packs: 檢查過、有啟用的（照名字排） }。
 */
function loadPacks(userData, disabled = []) {
  const dir = skinsDir(userData)
  const list = []
  const packs = []
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && PACK_ID.test(e.name))
  } catch (_) {
    return { list, packs } // 還沒有任何造型包
  }
  for (const e of entries) {
    const res = validatePack(path.join(dir, e.name))
    if (res.ok && res.pack.id !== e.name) {
      res.ok = false
      res.errors.push(`資料夾名稱（${e.name}）跟 pack.json 的 id（${res.pack.id}）不一樣`)
      res.pack = null
    }
    const enabled = !disabled.includes(e.name)
    list.push({ ...res.info, id: e.name, ok: res.ok, enabled, errors: res.errors, warnings: res.warnings })
    if (res.ok && enabled) packs.push(res.pack)
  }
  list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
  packs.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
  return { list, packs }
}

/**
 * 匯入一個造型包資料夾：先檢查，沒問題才複製到 skins\<id>\（同一個 id 的舊版會被換掉）。
 * 先複製到暫存的資料夾再換名字，複製到一半失敗也不會弄壞原本裝好的。
 */
function importPack(src, userData) {
  const res = validatePack(src)
  if (!res.ok) return { ok: false, errors: res.errors, warnings: res.warnings, info: res.info }
  const id = res.pack.id
  const dir = skinsDir(userData)
  const dst = path.join(dir, id)
  // 選到的就是已經裝好的那個資料夾：什麼都不用做，same 讓呼叫的地方知道沒有東西被換掉
  if (path.resolve(src).toLowerCase() === path.resolve(dst).toLowerCase()) return { ok: true, id, replaced: false, same: true, warnings: res.warnings, info: res.info }
  const tmp = path.join(dir, `.${id}-${Date.now()}`)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.cpSync(src, tmp, { recursive: true, filter: (p) => !fs.lstatSync(p).isSymbolicLink() })
    const replaced = fs.existsSync(dst)
    if (replaced) fs.rmSync(dst, { recursive: true, force: true })
    renameRetry(tmp, dst)
    return { ok: true, id, replaced, warnings: res.warnings, info: res.info }
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (_) { /* 清不掉就算了 */ }
    return { ok: false, errors: [`複製失敗（${e.message}）`] }
  }
}

/** 造型包檔案的副檔名（內容是 zip）；匯入時 .zip 也收。 */
const PACK_EXT = '.pawpack'

/**
 * 匯入一個造型包：p 可以是 .pawpack／.zip 檔、資料夾裡的 pack.json，或整個資料夾（拖進視窗的）。
 * .pawpack 和 .zip 先解到造型包資料夾裡的暫存資料夾（名字開頭是 .，不會被當成造型包讀），
 * pack.json 在最外層或在唯一的一個資料夾裡（Windows 壓縮資料夾會多包一層）都可以，
 * 之後跟匯入資料夾一樣交給 importPack 檢查和複製，暫存的最後刪掉。見 docs/skins.md「打包成一個檔案」。
 */
function importPackPath(p, userData) {
  let st
  try {
    st = typeof p === 'string' && path.isAbsolute(p) ? fs.statSync(p) : null
  } catch (_) {
    st = null
  }
  if (!st) return { ok: false, errors: ['找不到這個檔案或資料夾'] }
  if (st.isDirectory()) return importPack(p, userData)
  const base = path.basename(p).toLowerCase()
  if (base === 'pack.json') return importPack(path.dirname(p), userData)
  if (!['.pawpack', '.zip'].includes(path.extname(base))) {
    return { ok: false, errors: [`要選 ${PACK_EXT} 檔、.zip 檔，或造型包資料夾裡的 pack.json`] }
  }
  // 檔案本身：裡面的內容解開最多 50 MB，PNG、JPG 不會再壓小，檔案頂多比內容多一點點
  if (st.size > LIMITS.packBytes + 1024 * 1024) return { ok: false, errors: [`檔案太大了（上限 ${LIMITS.packBytes / 1048576} MB）`] }

  const tmp = path.join(skinsDir(userData), `.incoming-${Date.now()}-${process.pid}`)
  try {
    try {
      zip.extractZip(fs.readFileSync(p), tmp, { files: LIMITS.files, bytes: LIMITS.packBytes })
    } catch (e) {
      if (e instanceof zip.ZipError) return { ok: false, errors: [`檔案打不開：${e.message}`] }
      throw e
    }
    let root = tmp
    if (!fs.existsSync(path.join(tmp, 'pack.json'))) {
      const top = fs.readdirSync(tmp, { withFileTypes: true })
      if (top.length === 1 && top[0].isDirectory() && fs.existsSync(path.join(tmp, top[0].name, 'pack.json'))) root = path.join(tmp, top[0].name)
      else return { ok: false, errors: ['裡面找不到 pack.json（要放在最外層，或在唯一的一個資料夾裡）'] }
    }
    return importPack(root, userData)
  } catch (e) {
    return { ok: false, errors: [`匯入失敗（${e.message}）`] }
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch (_) { /* 清不掉就算了，下次啟動不會讀開頭是 . 的資料夾 */ }
  }
}

/**
 * 把裝好的造型包存成一個 .pawpack 檔（zip，pack.json 在最外層）。
 * 先寫成暫存檔再改名，寫到一半失敗不會留下壞掉的檔案。
 */
function exportPackFile(id, userData, file) {
  if (typeof id !== 'string' || !PACK_ID.test(id)) return { ok: false, error: '造型包的 id 不對' }
  const src = path.join(skinsDir(userData), id)
  if (!fs.existsSync(path.join(src, 'pack.json'))) return { ok: false, error: '找不到這個造型包' }
  const tmp = `${file}.tmp-${process.pid}`
  try {
    fs.writeFileSync(tmp, zip.createZip(zip.folderEntries(src)))
    renameRetry(tmp, file)
    return { ok: true, file }
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }) } catch (_) { /* 清不掉就算了 */ }
    return { ok: false, error: `匯出失敗（${e.message}）` }
  }
}

/**
 * 改名（搬檔案、資料夾）。Windows 上剛寫好的檔案常被防毒、搜尋索引暫時抓著，改名會 EPERM／EBUSY／EACCES，
 * 等一下再試（最多大約 1 秒）。2026-12-07 測到：匯入 300 次大約失敗 3 次「複製失敗（EPERM … rename …）」。
 */
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (e) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
}

/** 刪掉一個裝好的造型包（只刪 skins 資料夾底下、名字合法的）。 */
function removePack(id, userData) {
  if (typeof id !== 'string' || !PACK_ID.test(id)) return false
  const dst = path.join(skinsDir(userData), id)
  if (!fs.existsSync(dst)) return false
  fs.rmSync(dst, { recursive: true, force: true })
  return true
}

/** 造型包裡一張 sheet 的圖，轉成 data URL 給畫面用（只讀檢查過、有啟用的造型包裡登記的圖）。 */
function sheetDataUrl(userData, packs, packId, sheetId) {
  const pack = packs.find((p) => p.id === packId)
  const sh = pack && Object.prototype.hasOwnProperty.call(pack.sheets, sheetId) ? pack.sheets[sheetId] : null
  if (!sh) return null
  const root = path.join(skinsDir(userData), packId)
  const file = path.resolve(root, sh.file)
  if (!file.startsWith(path.resolve(root) + path.sep) || !insideFolder(root, file)) return null
  try {
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`
  } catch (_) {
    return null
  }
}

/** 造型包裡一張背景圖轉成 data URL（只讀 pack.json 的 background 用到、檢查過的圖）。 */
function backgroundDataUrl(userData, packs, packId, file) {
  const pack = packs.find((p) => p.id === packId)
  if (!pack || typeof file !== 'string' || !(pack.backgrounds || []).includes(file)) return null
  const root = path.join(skinsDir(userData), packId)
  const abs = path.resolve(root, file)
  if (!abs.startsWith(path.resolve(root) + path.sep) || !insideFolder(root, abs)) return null
  try {
    const size = imageSize(abs)
    if (!size) return null
    return `data:image/${size.type === 'jpg' ? 'jpeg' : 'png'};base64,${fs.readFileSync(abs).toString('base64')}`
  } catch (_) {
    return null
  }
}

module.exports = {
  validatePack, loadPacks, importPack, importPackPath, exportPackFile, PACK_EXT, removePack, renameRetry, sheetDataUrl, backgroundDataUrl, skinsDir, insideFolder, pngSize, jpgSize, imageSize,
  LIMITS, CHAR_ANIMS, ENEMY_ANIMS, FORMAT, PACK_ID, LOCAL_ID, LAYERS, RARITY_KEYS, AP_START, apToStart,
}
