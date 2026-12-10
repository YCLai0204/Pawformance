'use strict'

/**
 * 造型包視窗（docs/skins.md「造型包視窗」）：上面一排分頁，分隔線左邊是管理（裝好的造型包、原本的地圖和角色），
 * 右邊是編輯器（打開一個造型包之後「開始編輯」換成基本資料、角色、地圖、圖片、動畫）。
 *
 * pack 是 pack.json 原本的樣子（不是 skins.js 整理過的），直接改它，儲存時整份交給主程序寫回去，
 * 所以手寫的欄位、這裡還不會編的欄位（地圖、角色的資料在第 6b 步）都會原樣留著。
 * 圖片由主程序讀成 data URL 給這裡（images），切格子、預覽都在畫面這邊畫，
 * 對齊方式跟 skin-art.js 一樣：每格的下緣中間是腳底，anchorY 往上調，faceLeft 的圖翻過來。
 * pack 的內容（名字之類）可能是別人寫的：一律用 textContent 放進畫面，不用 innerHTML。
 */

const api = window.editorAPI
const $ = (sel) => document.querySelector(sel)
const $$ = (sel) => Array.from(document.querySelectorAll(sel))

const MAX_FRAMES = 64    // 一個動畫最多幾格（同 skins.js 的 LIMITS.framesPerAnim）
const MAX_VARIANTS = 8   // 一個動作最多幾個版本
const MAX_SIDE = 4096    // 圖最大邊長
const INSET = 0.5        // 切格子時往內縮半格像素，避免混到旁邊那一格（同 skin-art.js）
const LOCAL_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/
const PACK_ID = /^[a-z0-9][a-z0-9-]{0,31}$/

/** 圖片的資料夾（docs/skins.md「圖片的資料夾」）：images 底下照用途分四類。 */
const FOLDERS = [
  { id: 'characters', name: '角色' },
  { id: 'monsters', name: '怪物' },
  { id: 'items', name: '道具' },
  { id: 'other', name: '其他' },
]
const folderName = (f) => (FOLDERS.find((x) => x.id === f) || { name: '還沒分類' }).name

/** 這張 sheet 的圖放在哪一類資料夾；直接放在 images 底下或別的地方的是 null（還沒分類）。 */
function sheetFolder(sid) {
  const sh = pack && pack.sheets[sid]
  const m = sh && typeof sh.file === 'string' && /^images\/(characters|monsters|items|other)\/[^/]+$/.exec(sh.file)
  return m ? m[1] : null
}

/** 這一類資料夾裡的 sheet（照 pack.json 的順序）。 */
function sheetsIn(folder) {
  return Object.keys(pack.sheets).filter((sid) => sheetFolder(sid) === folder)
}

/** 動作的中文名字（docs/skins.md 的表）。 */
const ACT_NAMES = {
  idle: '站著', walk: '走路', run: '跑', sleep: '睡覺', held: '被抓著', fall: '掉下來', startle: '被戳',
  dizzy: '頭暈', faint: '累倒', type: '打字', pounce: '撲游標', climb: '爬牆', hang: '倒掛', sit: '坐著',
  fly: '飛', takeoff: '起飛', land: '降落', swim: '游', leap: '跳出水面', attack: '攻擊', hit: '被打', die: '倒下',
}

let pack = null          // pack.json 的內容（照原本的樣子）
let packId = ''          // 正在編哪一個（skins 裡的資料夾名稱，也是 id）
let packDir = ''
let lastCheck = null     // 上次儲存（或打開）時的檢查結果
let dirty = false
let view = 'installed'
const EDIT_VIEWS = ['start', 'info', 'chars', 'maps', 'sheets', 'anims'] // 編輯器的頁面（上面多一條工具列）
let curSheet = null      // 「圖片」選到的 sheet id
let curSlot = 'scratch'  // 「動畫」選到的動作（animSlots 的 key）
let curVariant = 0       // 有好幾個版本的動作：正在編第幾個
let scratch = null       // 試播用的動畫（不會存）
const images = new Map() // 圖片的相對路徑 → { img, w, h, ready, error }
let preview = { dir: 1, zoom: 2, playing: true, start: performance.now(), pausedAt: 0 }
let sheetZoom = 'auto'
let addFolder = 'characters' // 「圖片」頁加圖、拼圖放到哪一類（從表單過來的話照表單的類別）
let animReturn = null        // 從地圖、角色的表單跳到「動畫」頁：{ view, label }，上面有按鈕回去
let curMap = 0               // 「地圖」頁選到第幾張地圖、第幾層（表單在 editor-forms.js）
let curLayer = 0
let mapTab = 'info'         // 地圖頁上面的分頁：info（基本資料）、loot（材料和飾品）、layers（每一層）
let layerTab = 'foes'       // 每一層裡的分頁：foes（怪物）、boss（頭目）、treasures（收藏品）
let curFoe = 0              // 怪物分頁選到第幾種怪物
let curBg = -1              // 背景分頁選到哪一個：-1 是地圖預設，0 以上是第幾層
let bgFiles = null          // images/backgrounds 裡有哪些圖（第一次打開背景分頁才問主程序）
let curChar = 0              // 「角色」頁選到第幾個

// ---------------------------------------------------------------- 小工具

/** 建一個元素：attrs 的 text 是文字、on開頭的是事件；子元素可以是元素或文字。 */
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') e.className = v
    else if (k === 'text') e.textContent = v
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'value') e.value = v
    else if (k === 'checked') e.checked = !!v
    else if (v === true) e.setAttribute(k, '')
    else e.setAttribute(k, v)
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c)
  return e
}

const clampInt = (v, min, max, fallback) => (Number.isInteger(v) && v >= min && v <= max ? v : fallback)
const range = (from, n) => Array.from({ length: Math.max(0, n) }, (_, i) => from + i)
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/** 檔名 → 可以當 id 的樣子（同 skin-editor.js 的 safeName）。 */
function safeId(name, fallback = 'sheet') {
  const s = String(name || '').toLowerCase().replace(/\.png$/i, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 36)
  return /^[a-z0-9]/.test(s) ? s : fallback
}

function uniqueSheetId(base) {
  const b = safeId(base)
  let id = b
  for (let i = 2; pack.sheets[id]; i++) id = `${b}-${i}`
  return id
}

function setStatus(msg, kind) {
  const s = $('#status')
  s.textContent = msg
  s.className = `ed-status${kind ? ` ${kind}` : ''}`
}

function markDirty() {
  if (!dirty) {
    dirty = true
    api.setDirty(true)
  }
  renderChrome()
  scheduleCheck()
}

// ---------------------------------------------------------------- 邊改邊檢查

/**
 * 改了東西停一下（CHECK_DELAY）就把畫面上還沒存的內容送給主程序照匯入的規則檢查（docs/skins.md 第 6c 步），
 * 回來的每個問題有 path（例如 maps[0].layers[1].enemies[0].name），畫面上 data-path 對得上的欄位就標紅框，
 * 滑鼠移上去看原因；上面的分頁、清單、每一層的分頁有問題的也標出來。只改外框和小圓點，不多出整行的字，打字時版面不會跳。
 */
const CHECK_DELAY = 500
let problems = []   // [{ path, msg }]
let checkWarns = [] // 提醒（不擋載入）
let checkTimer = null
let checkSeq = 0
let checked = false // 這個造型包檢查過了沒（還沒回來之前不顯示「檢查通過」）

function scheduleCheck() {
  clearTimeout(checkTimer)
  checkTimer = setTimeout(runCheck, CHECK_DELAY)
}

async function runCheck() {
  if (!pack) return
  const seq = ++checkSeq
  const res = await api.check(pack)
  if (seq !== checkSeq || !res || !pack) return // 檢查的時候又改了：等下一次
  problems = res.problems || []
  checkWarns = res.warnings || []
  checked = true
  applyMarks()
  renderCheckBadge()
  if (view === 'info') renderCheckList()
}

/** 「maps[0].layers[1].name」→ ['maps', 0, 'layers', 1, 'name'] */
function parsePath(p) {
  const out = []
  String(p || '').replace(/([^.[\]]+)|\[(\d+)\]/g, (m, name, idx) => {
    out.push(idx !== undefined ? Number(idx) : name)
    return ''
  })
  return out
}

/**
 * 錯誤的 path 屬於畫面上 data-path 這一欄（一樣，或是它底下的）。
 * 每一層的背景在「背景」分頁改，不算在「每一層」的分頁和層的按鈕上（那邊找不到可以改的地方）。
 */
const isBgPath = (p) => /\.background(\.|$)/.test(p)
const underPath = (err, at) => (err === at || err.startsWith(`${at}.`) || err.startsWith(`${at}[`))
  && !(isBgPath(err) && /\.layers(\[\d+\])?$/.test(at))
/** 一個元素管哪幾欄：data-path 可以用「|」隔開好幾個（例如分頁「材料和飾品」管材料、飾品名字、飾品圖示）。 */
const pathsOf = (e) => e.dataset.path.split('|')

/** 問題在哪一頁：角色、地圖、圖片，其他的在基本資料。 */
function pageOf(p) {
  const head = parsePath(p)[0]
  return head === 'characters' ? 'chars' : head === 'maps' ? 'maps' : head === 'sheets' ? 'sheets' : 'info'
}

/** 畫面上有 data-path 的欄位、清單、分頁：有問題的標起來（滑鼠移上去看原因）。每次畫完頁面都要叫一次。 */
function applyMarks() {
  for (const e of document.querySelectorAll('[data-path]')) {
    const ats = pathsOf(e)
    if (flash && e.dataset.path === flash.path && performance.now() < flash.until) e.classList.add('ed-flash')
    const mine = problems.filter((p) => ats.some((at) => underPath(p.path, at)))
    e.classList.toggle('has-problem', mine.length > 0)
    if (e.dataset.title0 === undefined) e.dataset.title0 = e.title || ''
    const from = ats.length === 1 ? ats[0] : '' // 管好幾欄的（分頁）從頭寫位置
    e.title = mine.length ? mine.slice(0, 5).map((p) => `${describePath(p.path, from)}${p.msg}`).join('\n') : e.dataset.title0
  }
  // 上面的分頁：有幾個問題
  for (const b of $$('.ed-nav button[data-edit]')) {
    const n = problems.filter((p) => pageOf(p.path) === b.dataset.view).length
    if (n) b.dataset.count = n > 99 ? '99+' : String(n)
    else delete b.dataset.count
  }
}

/** 上面工具列的「檢查」：幾個問題，按一下到基本資料看清單。 */
function renderCheckBadge() {
  const b = $('#btn-check')
  b.hidden = !pack || !checked
  b.classList.toggle('bad', problems.length > 0)
  b.textContent = problems.length ? `⚠ ${problems.length} 個問題` : '✓ 檢查通過'
}

const FIELD_NAMES = {
  id: 'id', name: '名字', author: '作者', format: 'format', fact: '小知識', trait: '個性', size: '大小', map: '地圖',
  ap: 'Lv.1 的點數', move: '移動方式', aquatic: '一直待在水裡', weapon: '專屬武器', armor: '專屬護身', names: '名字', icons: '圖示',
  sig: '特色', main: '主要數值', base: '類型', intro: '介紹', colors: '顏色', materials: '材料', common: '材料', rare: '稀有材料',
  icon: '圖示', accNames: '飾品名字', accIcons: '飾品圖示', series: '飾品系列', scale: '大小', file: '檔案', frameW: '每格寬',
  frameH: '每格高', anchorY: '腳底往上', delays: '每格時間', fps: '每秒幾格', anims: '動作', layers: '每一層', enemies: '怪物',
  treasures: '收藏品', boss: '頭目', hard: '困難收藏品', sheets: '圖片', maps: '地圖', characters: '角色', frames: '格子',
  background: '背景', crop: '框選的範圍',
}

/** path → 看得懂的位置（「角色「測試劍士」› 動作 站著（idle）› 」）；from 是已經在那一欄了，前面的就不寫。 */
function describePath(p, from = '') {
  const t = parsePath(p)
  const skip = parsePath(from).length
  const parts = []
  let obj = pack
  for (let i = 0; i < t.length; i++) {
    const k = t[i]
    const next = obj && typeof obj === 'object' ? obj[k] : undefined
    let label = null
    if (typeof k === 'number') {
      const parent = t[i - 1]
      const nm = isObj(next) && (next.name || next.id) ? `「${next.name || next.id}」` : ''
      if (parent === 'characters') label = `角色${nm || ` ${k + 1}`}`
      else if (parent === 'maps') label = `地圖${nm || ` ${k + 1}`}`
      else if (parent === 'layers') label = `第 ${k + 1} 層`
      else if (parent === 'enemies') label = `怪物 ${k + 1}${nm}`
      else if (parent === 'treasures') label = `${['普通', '稀有', '史詩', '傳說'][k] || `第 ${k + 1} 個`}收藏品${nm}`
      else if (Array.isArray(obj) && t[i - 2] === 'anims') label = `版本 ${k + 1}`
      else label = `第 ${k + 1} 個`
    } else if (['characters', 'maps', 'layers', 'enemies', 'treasures'].includes(k) && typeof t[i + 1] === 'number') {
      label = null // 跟後面的編號一起寫
    } else if (t[i - 1] === 'anims') label = `${ACT_NAMES[k] || k}（${k}）`
    else if (t[i - 1] === 'sheets') label = `圖片「${k}」`
    else if (k === 'boss') label = `頭目${isObj(next) && next.name ? `「${next.name}」` : ''}`
    else if (k === 'sheets' && t.length === 1) label = '圖片'
    else label = FIELD_NAMES[k] || k
    if (label && i >= skip) parts.push(label)
    obj = next
  }
  return parts.length ? `${parts.join(' › ')}：` : ''
}

/** 檢查結果的清單（基本資料頁）：照頁面分組，點一下跳到那一欄。 */
function renderCheckList() {
  const box = $('#info-check')
  box.textContent = ''
  if (!checked) {
    box.append(el('p', { class: 'ed-note', text: '檢查中' }))
    return
  }
  if (!problems.length) box.append(el('p', { class: 'ok', text: '✓ 檢查通過，存了重新啟動就會載入（停用的話在「已安裝的造型包」打開）' }))
  else {
    box.append(el('p', { text: `有 ${problems.length} 個地方要改，造型包才會載入（點一下跳過去）：` }))
    const names = { info: '基本資料', chars: '角色', maps: '地圖', sheets: '圖片' }
    for (const pg of ['info', 'chars', 'maps', 'sheets']) {
      const list = problems.filter((p) => pageOf(p.path) === pg)
      if (!list.length) continue
      box.append(el('div', { class: 'ed-group', text: `${names[pg]}（${list.length}）` }),
        el('ul', { class: 'bad' }, list.map((p) => el('li', {}, el('button', { type: 'button', class: 'ed-link', onclick: () => goToProblem(p.path) },
          `${describePath(p.path)}${p.msg}`)))))
    }
  }
  if (checkWarns.length) box.append(el('p', { class: 'ed-note', text: '提醒（不影響載入）：' }), el('ul', { class: 'warn' }, checkWarns.map((t) => el('li', { text: t }))))
}

/** 跳到出問題的那一欄：換到那一頁、選到那個角色／地圖／那一層，捲過去閃一下。 */
function goToProblem(p) {
  const t = parsePath(p)
  const pg = pageOf(p)
  if (pg === 'chars') curChar = t[1]
  if (pg === 'maps') {
    curMap = t[1]
    // 換到對的分頁：背景、材料和飾品、每一層（怪物、頭目、收藏品），其他的在基本資料
    if (isBgPath(p)) {
      mapTab = 'bg'
      curBg = t[2] === 'layers' && typeof t[3] === 'number' ? t[3] : -1
    } else if (t[2] === 'layers') {
      mapTab = 'layers'
      if (typeof t[3] === 'number') curLayer = t[3]
      if (t[4] === 'enemies') {
        layerTab = 'foes'
        if (typeof t[5] === 'number') curFoe = t[5]
      } else if (t[4] === 'boss') layerTab = 'boss'
      else if (t[4] === 'treasures' || t[4] === 'hard') layerTab = 'treasures'
    } else mapTab = ['materials', 'series', 'accNames', 'accIcons'].includes(t[2]) ? 'loot' : 'info'
  }
  if (pg === 'sheets' && t[1]) curSheet = t[1]
  showView(pg)
  requestAnimationFrame(() => {
    // 對得上的欄位裡挑最接近的（data-path 最長的）
    let best = null
    for (const e of document.querySelectorAll(`#view-${pg} [data-path]`)) {
      const hit = pathsOf(e).filter((at) => underPath(p, at)).sort((a, b) => b.length - a.length)[0]
      if (hit && (!best || hit.length > best.len)) best = { e, len: hit.length }
    }
    if (!best) return
    best = best.e
    best.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(best.tagName)) best.focus({ preventScroll: true })
    best.classList.remove('ed-flash')
    void best.offsetWidth
    best.classList.add('ed-flash')
    // 縮圖載入好時頁面會再畫一次：閃的時間內重畫的話新的那一欄也要閃
    flash = { path: best.dataset.path, until: performance.now() + 1400 }
  })
}
let flash = null

// ---------------------------------------------------------------- 圖片

let refreshQueued = false
/** 圖載入好了：下一格重畫目前這一頁。 */
function refresh() {
  if (refreshQueued) return
  refreshQueued = true
  requestAnimationFrame(() => {
    refreshQueued = false
    renderView()
  })
}

/** 圖片（相對路徑）；第一次用到才跟主程序要，還沒載入好回傳的 ready 是 false。 */
function image(file, url) {
  if (typeof file !== 'string' || !file) return null
  let s = images.get(file)
  if (s && !url) return s
  s = { img: new Image(), ready: false, error: '', w: 0, h: 0 }
  images.set(file, s)
  const done = (r) => {
    if (!r || r.error) {
      s.error = (r && r.error) || '讀不到'
      refresh()
      return
    }
    s.w = r.w
    s.h = r.h
    s.img.onload = () => {
      s.ready = true
      refresh()
    }
    s.img.src = r.dataUrl
  }
  if (url) done(url)
  else api.image(file).then(done, () => done(null))
  return s
}

/** 一張 sheet 切好的樣子；圖還沒載入好回傳 { ready: false }。 */
function sheetInfo(sid) {
  const sh = pack && isObj(pack.sheets) ? pack.sheets[sid] : null
  if (!isObj(sh)) return null
  const im = image(sh.file)
  if (!im || !im.ready) return { sh, im, ready: false }
  const frameW = clampInt(sh.frameW, 1, im.w, im.w)
  const frameH = clampInt(sh.frameH, 1, im.h, im.h)
  const cols = Math.max(1, Math.floor(im.w / frameW))
  const rows = Math.max(1, Math.floor(im.h / frameH))
  return {
    sh, im, ready: true, img: im.img, w: im.w, h: im.h, frameW, frameH, cols, rows, count: cols * rows,
    faceLeft: sh.faceLeft === true, anchorY: clampInt(sh.anchorY, 0, frameH, 0),
  }
}

/** 把一格縮放到剛好放進 size × size 的方框（縮圖用，照原本的方向）。 */
function drawCellFit(c, info, frame, x, y, size) {
  if (!info || !info.ready || frame < 0 || frame >= info.count) return
  const k = Math.min(size / info.frameW, size / info.frameH)
  const w = info.frameW * k
  const h = info.frameH * k
  c.imageSmoothingEnabled = k < 1
  c.drawImage(info.img, (frame % info.cols) * info.frameW + INSET, Math.floor(frame / info.cols) * info.frameH + INSET,
    info.frameW - INSET * 2, info.frameH - INSET * 2, x + (size - w) / 2, y + (size - h) / 2, w, h)
}

/** 跟桌面、冒險視窗一樣的畫法：(x, y) 是腳底，k 是放大倍數，dir 是要面向哪邊（skin-art.js 的 drawFrame）。 */
function drawFrameAt(c, info, frame, x, y, k, dir) {
  if (!info || !info.ready || frame < 0 || frame >= info.count) return
  const w = info.frameW * k
  const h = info.frameH * k
  c.save()
  c.translate(x, y + info.anchorY * k)
  if ((info.faceLeft ? -1 : 1) * dir < 0) c.scale(-1, 1)
  c.imageSmoothingEnabled = false
  c.drawImage(info.img, (frame % info.cols) * info.frameW + INSET, Math.floor(frame / info.cols) * info.frameH + INSET,
    info.frameW - INSET * 2, info.frameH - INSET * 2, -w / 2, -h, w, h)
  c.restore()
}

/** 縮圖 canvas（清單、格子條用）。 */
function thumb(info, frame, size) {
  const cv = el('canvas', { width: size, height: size })
  drawCellFit(cv.getContext('2d'), info, frame, 0, 0, size)
  return cv
}

/**
 * 整張圖畫上格線、格子編號、腳底線；picked 是動畫用到的格子（在格子上標第幾格）。
 * 回傳 canvas，點下去回呼 onPick(格子編號)。
 */
function sheetCanvas(info, zoom, picked, onPick) {
  const z = Math.max(0.1, Math.min(zoom, 8192 / Math.max(info.w, info.h)))
  const cv = el('canvas', { width: Math.round(info.w * z), height: Math.round(info.h * z) })
  const c = cv.getContext('2d')
  c.imageSmoothingEnabled = z < 1
  c.drawImage(info.img, 0, 0, info.w * z, info.h * z)
  const fw = info.frameW * z
  const fh = info.frameH * z
  // 腳底線（每列一條）
  c.strokeStyle = 'rgba(20, 170, 150, 0.9)'
  c.setLineDash([4, 3])
  c.lineWidth = 1
  for (let r = 0; r < info.rows; r++) {
    const y = Math.round((r + 1) * fh - info.anchorY * z) - 0.5
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(info.cols * fw, y)
    c.stroke()
  }
  c.setLineDash([])
  // 格線
  c.strokeStyle = 'rgba(255, 70, 120, 0.75)'
  for (let i = 0; i <= info.cols; i++) {
    const x = Math.round(i * fw) + 0.5
    c.beginPath()
    c.moveTo(x, 0)
    c.lineTo(x, info.rows * fh)
    c.stroke()
  }
  for (let i = 0; i <= info.rows; i++) {
    const y = Math.round(i * fh) + 0.5
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(info.cols * fw, y)
    c.stroke()
  }
  // 格子編號、動畫用到的格子
  const order = new Map()
  ;(picked || []).forEach((f, i) => order.set(f, (order.get(f) || []).concat(i + 1)))
  c.font = '10px Segoe UI, sans-serif'
  c.textBaseline = 'top'
  if (fw >= 18 && fh >= 14) {
    for (let f = 0; f < info.count; f++) {
      const x = (f % info.cols) * fw
      const y = Math.floor(f / info.cols) * fh
      const used = order.get(f)
      if (used) {
        c.fillStyle = 'rgba(255, 134, 165, 0.28)'
        c.fillRect(x + 1, y + 1, fw - 2, fh - 2)
      }
      const label = used ? `${f} ▸${used.join(',')}` : String(f)
      const tw = c.measureText(label).width
      c.fillStyle = used ? 'rgba(200, 40, 90, 0.85)' : 'rgba(0, 0, 0, 0.55)'
      c.fillRect(x + 1, y + 1, tw + 4, 13)
      c.fillStyle = '#fff'
      c.fillText(label, x + 3, y + 2)
    }
  }
  if (onPick) {
    cv.addEventListener('click', (e) => {
      const rect = cv.getBoundingClientRect()
      const col = Math.floor(((e.clientX - rect.left) * (cv.width / rect.width)) / fw)
      const row = Math.floor(((e.clientY - rect.top) * (cv.height / rect.height)) / fh)
      if (col >= 0 && col < info.cols && row >= 0 && row < info.rows) onPick(row * info.cols + col)
    })
  }
  return cv
}

/** 放大倍數：auto 照可以用的寬度（放得下就用整數倍，像素才不會糊）。 */
function fitZoom(setting, w, avail) {
  if (setting !== 'auto') return Number(setting)
  const z = avail / w
  return z >= 1 ? Math.min(4, Math.floor(z)) : Math.max(0.1, z)
}

// ---------------------------------------------------------------- 動畫的資料

/**
 * pack.json 裡所有的動作：角色、每層的怪物和頭目；第一個是試播（不會存）。
 * 每一個 { key, group, label, holder, name }：動作的資料在 holder[name]（可能是清單 = 好幾個版本）。
 */
function animSlots() {
  const out = [{ key: 'scratch', group: '', label: '試播（不會存）', holder: { get anim() { return scratch }, set anim(v) { scratch = v } }, name: 'anim' }]
  // folders：左邊清單的資料夾（key 記打開了沒有、label 顯示、path 標有沒有問題）
  const add = (group, who, anims, keyBase, folders) => {
    if (!isObj(anims)) return
    for (const act of Object.keys(anims)) {
      out.push({ key: `${keyBase}.${act}`, group, label: `${who ? `${who} › ` : ''}${ACT_NAMES[act] || act}（${act}）`, act: `${ACT_NAMES[act] || act}（${act}）`, holder: anims, name: act, path: `${pathBase}.anims.${act}`, folders })
    }
  }
  let pathBase = ''
  const charsFolder = { key: 'chars', label: '角色', path: 'characters' }
  ;(Array.isArray(pack.characters) ? pack.characters : []).forEach((ch, ci) => {
    pathBase = `characters[${ci}]`
    if (isObj(ch)) add(`角色：${ch.name || ch.id || ci + 1}`, '', ch.anims, `c${ci}`, [charsFolder, { key: `c${ci}`, label: ch.name || ch.id || `角色 ${ci + 1}`, path: `characters[${ci}].anims` }])
  })
  ;(Array.isArray(pack.maps) ? pack.maps : []).forEach((m, mi) => {
    if (!isObj(m) || !Array.isArray(m.layers)) return
    const mapFolder = { key: `m${mi}`, label: `地圖：${m.name || m.id || mi + 1}`, path: `maps[${mi}].layers` }
    m.layers.forEach((L, li) => {
      if (!isObj(L)) return
      const group = `怪物：${m.name || m.id || mi + 1} 第 ${li + 1} 層`
      const lp = `maps[${mi}].layers[${li}]`
      const layerFolder = { key: `m${mi}.${li}`, label: `第 ${li + 1} 層${L.name ? `・${L.name}` : ''}`, path: `${lp}.enemies|${lp}.boss` }
      ;(Array.isArray(L.enemies) ? L.enemies : []).forEach((en, ei) => {
        pathBase = `${lp}.enemies[${ei}]`
        if (isObj(en)) add(group, en.name || en.id, en.anims, `m${mi}.${li}.e${ei}`, [mapFolder, layerFolder, { key: `m${mi}.${li}.e${ei}`, label: en.name || en.id || `怪物 ${ei + 1}`, path: `${pathBase}.anims` }])
      })
      pathBase = `${lp}.boss`
      if (isObj(L.boss)) add(group, `${L.boss.name || L.boss.id}（頭目）`, L.boss.anims, `m${mi}.${li}.boss`, [mapFolder, layerFolder, { key: `m${mi}.${li}.boss`, label: `👑 ${L.boss.name || L.boss.id || '頭目'}`, path: `${pathBase}.anims` }])
    })
  })
  return out
}

/** 一個動畫的資料 → { sheet, frames, fps, delays }（pack.json 的 from/count 換成格子清單）。 */
function readSpec(spec) {
  if (!isObj(spec)) return { sheet: '', frames: [], fps: 8, delays: null }
  let frames
  if (Array.isArray(spec.frames)) frames = spec.frames.filter((f) => Number.isInteger(f))
  else frames = range(Number.isInteger(spec.from) ? spec.from : 0, Number.isInteger(spec.count) ? Math.min(spec.count, MAX_FRAMES) : 1)
  const fps = typeof spec.fps === 'number' && spec.fps >= 1 && spec.fps <= 30 ? spec.fps : 8
  const delays = Array.isArray(spec.delays) && spec.delays.length === frames.length ? spec.delays.map((d) => clampInt(d, 10, 5000, 100)) : null
  return { sheet: typeof spec.sheet === 'string' ? spec.sheet : '', frames, fps, delays }
}

/**
 * 寫回去（改 spec 本身，其他不認得的欄位留著、排在後面）：連續的格子寫成 from/count，不然寫 frames；
 * 有 delays 就不寫 fps。欄位照 sheet、格子、時間的順序排，pack.json 打開來看比較順。
 */
function writeSpec(spec, m) {
  const extra = {}
  for (const [k, v] of Object.entries(spec)) if (!['sheet', 'from', 'count', 'frames', 'fps', 'delays'].includes(k)) extra[k] = v
  for (const k of Object.keys(spec)) delete spec[k]
  spec.sheet = m.sheet
  if (m.frames.length && m.frames.every((f, i) => f === m.frames[0] + i)) {
    spec.from = m.frames[0]
    spec.count = m.frames.length
  } else spec.frames = m.frames.slice()
  if (m.delays) spec.delays = m.delays.slice()
  else spec.fps = m.fps
  Object.assign(spec, extra)
}

/** 這個動作現在要編的那一個版本（物件）；試播還沒有的話是 null。 */
function slotSpec(slot) {
  const v = slot.holder[slot.name]
  if (Array.isArray(v)) {
    curVariant = Math.min(curVariant, v.length - 1)
    return v[curVariant]
  }
  return v
}

/** 改了動畫：試播不算修改（不會存）。 */
function changedSlot(slot) {
  if (slot.key !== 'scratch') markDirty()
  renderAnimDetail()
}

/** 第 t 秒播到第幾格（第幾個，不是格子編號）。 */
function frameIndex(m, t) {
  const n = m.frames.length
  if (!n) return -1
  if (m.delays) {
    const total = m.delays.reduce((a, b) => a + b, 0) / 1000
    let left = t % total
    for (let i = 0; i < n; i++) {
      left -= m.delays[i] / 1000
      if (left < 0) return i
    }
    return n - 1
  }
  return Math.floor(t * m.fps) % n
}

function durationOf(m) {
  return m.delays ? m.delays.reduce((a, b) => a + b, 0) / 1000 : m.frames.length / m.fps
}

/** 所有用到 sheet 的地方（動畫、圖示）：物件裡有 sheet 欄位的都算。 */
function sheetRefs(sid, fn) {
  let n = 0
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (isObj(v)) {
      if (v.sheet === sid) {
        n++
        if (fn) fn(v)
      }
      for (const [k, x] of Object.entries(v)) if (k !== 'sheets') walk(x)
    }
  }
  walk(pack)
  if (scratch && scratch.sheet === sid && fn) fn(scratch)
  return n
}

// ---------------------------------------------------------------- 打開、儲存

function load(res, stay) {
  pack = isObj(res.raw) ? res.raw : {}
  if (!isObj(pack.sheets)) pack.sheets = {}
  packDir = res.dir
  packId = res.id
  lastCheck = res.check || null
  problems = []
  checkWarns = []
  checked = false
  clearTimeout(checkTimer)
  checkTimer = setTimeout(runCheck, 50)
  dirty = false
  api.setDirty(false)
  images.clear()
  scratch = null
  curSheet = Object.keys(pack.sheets)[0] || null
  curSlot = 'scratch'
  curVariant = 0
  curMap = 0
  curLayer = 0
  curBg = -1
  bgFiles = null
  curChar = 0
  animReturn = null
  // 打開了：「開始編輯」換成基本資料、角色、地圖、圖片、動畫
  $('#nav-start').hidden = true
  for (const b of $$('[data-edit]')) b.hidden = false
  setStatus('已打開')
  showView(stay && stay !== 'start' && EDIT_VIEWS.includes(stay) ? stay : 'info')
}

/** 不再編了（正在編的造型包被刪掉、被匯入的換掉）：分頁回到「開始編輯」。 */
function unload(why) {
  pack = null
  packId = ''
  packDir = ''
  dirty = false
  scratch = null
  images.clear()
  $('#nav-start').hidden = false
  for (const b of $$('[data-edit]')) b.hidden = true
  setStatus('')
  problems = []
  checked = false
  renderCheckBadge()
  $('#welcome-error').textContent = why || ''
  if (EDIT_VIEWS.includes(view)) showView('start')
  else renderChrome()
}

function showError(res, where) {
  if (!res || res.canceled || res.ok) return
  const msg = res.error || '沒有成功'
  if (where) where.textContent = msg
  else setStatus(msg, 'dirty')
}

async function save() {
  if (!pack) return
  const res = await api.save(pack)
  if (!res || !res.ok) {
    setStatus((res && res.error) || '存檔失敗', 'dirty')
    return
  }
  dirty = false
  lastCheck = res.check
  scheduleCheck()
  const t = new Date()
  const problems = res.check && res.check.ok ? '' : `檢查有 ${(res.check && res.check.errors.length) || 0} 個問題（見「基本資料」）`
  const time = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  setStatus(res.unchanged
    ? `${time} 沒有修改，重新檢查了一次：${problems || '檢查通過'}`
    : `${time} 儲存了，重新啟動後生效${problems ? `；${problems}` : ''}`)
  renderChrome()
  if (view === 'info') renderInfo()
}

// ---------------------------------------------------------------- 畫面

function renderChrome() {
  $('#title-pack').textContent = pack ? ` — ${pack.name || pack.id || ''}${dirty ? ' *' : ''}` : ''
  // 儲存一直按得下去：沒有修改的話也會重新檢查一次、告訴你結果（灰掉的按鈕看起來像壞掉）
  for (const id of ['#btn-save', '#btn-folder', '#btn-copy', '#btn-export']) $(id).disabled = !pack
  if (dirty) setStatus('有修改還沒儲存', 'dirty')
  renderPackPick()
}

/** 工具列上「正在編輯」的選單：列出裝好的造型包，選別的就換編那一個（有沒存的修改會先問）。內容沒變就不重畫，免得打開的選單被關掉。 */
let packPickKey = ''
function renderPackPick() {
  const sel = $('#pack-pick')
  const items = ((skins && skins.skins.list) || []).map((p) => ({ id: p.id, name: p.name || p.id, ok: p.ok }))
  if (packId && !items.some((p) => p.id === packId)) items.unshift({ id: packId, name: packId, ok: true })
  // 正在編的那一個用編輯中的名字（基本資料改了名字，選單跟著變）
  for (const p of items) if (p.id === packId && pack) p.name = pack.name || packId
  const key = JSON.stringify([packId, items])
  if (key === packPickKey) return
  packPickKey = key
  sel.textContent = ''
  for (const p of items) sel.append(el('option', { value: p.id, text: p.ok ? p.name : `${p.name}（有問題）` }))
  sel.value = packId
}
$('#pack-pick').addEventListener('change', async (e) => {
  const id = e.target.value
  if (!id || id === packId) return
  const res = await api.editPack(id)
  if (res && res.ok) load(res, view)
  else {
    // 取消（不想丟掉沒存的修改）或打不開：選單換回原本的
    e.target.value = packId
    showError(res)
  }
})

function showView(v) {
  if (v === 'start' && pack) v = 'info'
  view = v
  for (const b of $$('.ed-nav button')) {
    b.classList.toggle('on', b.dataset.view === v)
    b.setAttribute('aria-selected', String(b.dataset.view === v))
  }
  for (const s of $$('.ed-view')) s.hidden = s.id !== `view-${v}`
  $('#edit-bar').hidden = !EDIT_VIEWS.includes(v)
  renderChrome()
  renderView()
}

function renderView() {
  if (view === 'installed') renderInstalled()
  else if (view === 'builtin') renderBuiltin()
  else if (view === 'start') renderStart()
  if (!pack) return
  if (view === 'info') renderInfo()
  else if (view === 'chars') renderChars()
  else if (view === 'maps') renderMaps()
  else if (view === 'sheets') renderSheets()
  else if (view === 'anims') renderAnims()
  applyMarks()
}

// ---- 基本資料

function renderInfo() {
  const idIn = $('#info-id')
  idIn.value = pack.id || ''
  if (document.activeElement !== $('#info-name')) $('#info-name').value = pack.name || ''
  if (document.activeElement !== $('#info-author')) $('#info-author').value = pack.author || ''
  $('#info-dir').textContent = `資料夾：${packDir}`
  const nSheets = Object.keys(pack.sheets).length
  const nMaps = Array.isArray(pack.maps) ? pack.maps.length : 0
  const nChars = Array.isArray(pack.characters) ? pack.characters.length : 0
  $('#info-counts').textContent = `圖片 ${nSheets} 張、地圖 ${nMaps} 張、角色 ${nChars} 個。地圖（每層的怪物、頭目、收藏品）在「地圖」頁，角色在「角色」頁，圖在「圖片」頁切格子，動畫在「動畫」頁組。`
  renderCheckList()
  applyMarks()
}

$('#info-name').addEventListener('input', (e) => {
  pack.name = e.target.value
  markDirty()
})
$('#info-author').addEventListener('input', (e) => {
  pack.author = e.target.value
  markDirty()
})

// ---- 圖片

function renderSheets() {
  const list = $('#sheet-list')
  list.textContent = ''
  const ids = Object.keys(pack.sheets)
  if (curSheet && !pack.sheets[curSheet]) curSheet = ids[0] || null
  if (!ids.length) list.append(el('p', { class: 'ed-empty', text: '還沒有圖片' }))
  const sel = $('#sheet-folder')
  sel.textContent = ''
  for (const f of FOLDERS) sel.append(el('option', { value: f.id, text: f.name, selected: f.id === addFolder }))
  // 照資料夾分組：角色、怪物、道具、其他，最後是還沒分類的
  for (const f of FOLDERS.map((x) => x.id).concat([null])) {
    const group = ids.filter((sid) => sheetFolder(sid) === f)
    if (!group.length) continue
    list.append(el('div', { class: 'ed-group', text: `${folderName(f)}${f ? `（images/${f}）` : ''}` }))
    for (const sid of group) {
      const info = sheetInfo(sid)
      const sub = !info ? '格式不對' : info.im && info.im.error ? info.im.error : info.ready ? `${info.w}×${info.h}，${info.count} 格` : '載入中'
      list.append(el('button', { type: 'button', class: sid === curSheet ? 'on' : '', 'data-path': `sheets.${sid}`, onclick: () => { curSheet = sid; renderSheets() } },
        info && info.ready ? thumb(info, 0, 36) : el('canvas', { width: 36, height: 36 }),
        el('span', { class: 'ed-item-text' }, el('span', { text: sid }), el('small', { text: sub }))))
    }
  }
  renderSheetDetail()
}

function renderSheetDetail() {
  const box = $('#sheet-detail')
  box.textContent = ''
  if (!curSheet) {
    box.append(el('p', { class: 'ed-empty', text: '先在左邊加一張圖' }))
    return
  }
  const sid = curSheet
  const sh = pack.sheets[sid]
  const info = sheetInfo(sid)
  const card = el('div', { class: 'card' })
  box.append(card)
  // id：改名字的話，用到這張圖的動畫、圖示一起改
  const idIn = el('input', { type: 'text', value: sid, maxlength: 40, spellcheck: 'false' })
  const idErr = el('span', { class: 'ed-error' })
  idIn.addEventListener('change', () => {
    const v = idIn.value.trim()
    if (v === sid) return
    if (!LOCAL_ID.test(v)) idErr.textContent = 'id 只能用小寫英文、數字、- 和 _'
    else if (pack.sheets[v]) idErr.textContent = `已經有「${v}」了`
    else {
      renameSheet(sid, v)
      curSheet = v
      markDirty()
      renderSheets()
    }
  })
  card.append(el('h2', { text: '這張圖' }),
    el('div', { class: 'ed-row' }, el('label', { class: 'ed-inline' }, 'id', idIn), idErr),
    el('p', { class: 'ed-note', 'data-path': `sheets.${sid}.file`, text: `檔案：${sh.file || '（沒有）'}${info && info.ready ? `，${info.w}×${info.h} px` : ''}` }),
    el('div', { class: 'ed-row' }, el('label', { class: 'ed-inline' }, '放在', folderSelect(sid)),
      el('span', { class: 'ed-note', text: '換一類的話圖片檔案會搬到那個資料夾（images/角色 characters、怪物 monsters、道具 items、其他 other）' })))
  if (!info || !info.ready) {
    card.append(el('p', { class: 'ed-error', text: (info && info.im && info.im.error) || '圖片載入中…' }))
    return
  }
  // 每格大小：直接填 px，或填幾欄幾列算出來
  const num = (value, min, max, onChange, key) => {
    const i = el('input', { type: 'number', value, min, max, 'data-path': key ? `sheets.${sid}.${key}` : undefined })
    i.addEventListener('change', () => {
      const v = Math.round(Number(i.value))
      if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)))
    })
    return i
  }
  const setSheet = (patch) => {
    Object.assign(sh, patch)
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete sh[k]
    markDirty()
    renderSheets()
  }
  card.append(
    el('div', { class: 'ed-row' },
      el('label', { class: 'ed-inline' }, '每格寬', num(info.frameW, 1, info.w, (v) => setSheet({ frameW: v }), 'frameW'), 'px'),
      el('label', { class: 'ed-inline' }, '每格高', num(info.frameH, 1, info.h, (v) => setSheet({ frameH: v }), 'frameH'), 'px'),
      el('span', { class: 'ed-note', text: '或' }),
      el('label', { class: 'ed-inline' }, '幾欄', num(info.cols, 1, info.w, (v) => setSheet({ frameW: Math.floor(info.w / v) }))),
      el('label', { class: 'ed-inline' }, '幾列', num(info.rows, 1, info.h, (v) => setSheet({ frameH: Math.floor(info.h / v) }))),
      el('span', { class: 'ed-note', text: `共 ${info.count} 格` })),
    el('div', { class: 'ed-row' },
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: info.faceLeft, onchange: (e) => setSheet({ faceLeft: e.target.checked ? true : undefined }) }),
        el('span', {}, el('strong', { text: '圖是面向左邊的' }), el('small', { text: '程式預設圖面向右，勾了會自動翻過來（很多遊戲素材的圖面向左）' }))),
      el('label', { class: 'ed-inline' }, '腳底往上', num(info.anchorY, 0, info.frameH, (v) => setSheet({ anchorY: v || undefined }), 'anchorY'), 'px'),
      el('span', { class: 'ed-note', text: '綠色虛線是腳底（圖下面有影子、留白的話往上調）' })),
  )
  const zoomSel = el('select', { onchange: (e) => { sheetZoom = e.target.value; renderSheetDetail() } },
    ['auto', '1', '2', '3', '4'].map((z) => el('option', { value: z, text: z === 'auto' ? '自動' : `${z} 倍`, selected: sheetZoom === z })))
  const canvasBox = el('div', { class: 'ed-canvas-box' })
  const refs = sheetRefs(sid)
  card.append(
    el('div', { class: 'ed-row' }, el('label', { class: 'ed-inline' }, '放大', zoomSel), el('span', { class: 'ed-note', text: '粉紅線是切出來的格子，左上角是格子編號' })),
    canvasBox,
    el('div', { class: 'ed-row' },
      el('button', { type: 'button', class: 'btn small', text: '用這張圖組動畫', onclick: () => {
        scratch = { sheet: sid, from: 0, count: Math.min(info.count, MAX_FRAMES), fps: 8 }
        curSlot = 'scratch'
        showView('anims')
      } }),
      el('button', { type: 'button', class: 'btn small danger', text: '從造型包拿掉這張圖', disabled: refs > 0, onclick: () => {
        delete pack.sheets[sid]
        markDirty()
        renderSheets()
      } }),
      el('span', { class: 'ed-note', text: refs ? `有 ${refs} 個動畫、圖示用到這張圖，要先改掉才能拿掉` : '拿掉只是不用了，圖片檔案還在資料夾裡' })),
  )
  requestAnimationFrame(() => {
    canvasBox.append(sheetCanvas(info, fitZoom(sheetZoom, info.w, Math.max(200, canvasBox.clientWidth - 4)), null, null))
  })
  applyMarks()
}

/** 這張圖放在哪一類：換了就把檔案搬過去（主程序也改磁碟上的 pack.json，不會有找不到圖的時候）。 */
function folderSelect(sid) {
  const cur = sheetFolder(sid)
  const sel = el('select', {},
    cur ? null : el('option', { value: '', text: '還沒分類', selected: true }),
    FOLDERS.map((f) => el('option', { value: f.id, text: f.name, selected: f.id === cur })))
  sel.addEventListener('change', async () => {
    const old = pack.sheets[sid].file
    const res = await api.moveImage(old, sel.value)
    if (!res || !res.ok) {
      showError(res || { error: '搬不了' })
      renderSheets()
      return
    }
    // 同一個檔案可能好幾張 sheet 在用（例如同一張圖切成不同大小的格子）
    for (const sh of Object.values(pack.sheets)) if (sh && sh.file === old) sh.file = res.file
    if (images.has(old)) {
      images.set(res.file, images.get(old))
      images.delete(old)
    }
    addFolder = sel.value
    setStatus(`搬到 ${res.file}`)
    renderSheets()
  })
  return sel
}

/** 選圖片的下拉選單內容：照資料夾分組（optgroup）。 */
function sheetOptions(selected) {
  const out = []
  for (const f of FOLDERS.map((x) => x.id).concat([null])) {
    const ids = Object.keys(pack.sheets).filter((sid) => sheetFolder(sid) === f)
    if (ids.length) out.push(el('optgroup', { label: folderName(f) }, ids.map((id) => el('option', { value: id, text: id, selected: id === selected }))))
  }
  return out
}

/** sheet 改名字：pack.sheets 照原本的順序換掉 key，用到它的動畫、圖示一起改。 */
function renameSheet(from, to) {
  const next = {}
  for (const [k, v] of Object.entries(pack.sheets)) next[k === from ? to : k] = v
  pack.sheets = next
  sheetRefs(from, (o) => { o.sheet = to })
}

/** 加一張已經切好格子的圖到 folder 這一類，回傳新的 sheet id（取消、失敗是 null）。 */
async function addSheetImage(folder) {
  const res = await api.addImage(folder)
  if (!res || !res.ok) {
    showError(res)
    return null
  }
  const id = uniqueSheetId(res.name)
  pack.sheets[id] = { file: res.file, frameW: res.w, frameH: res.h }
  image(res.file, res)
  curSheet = id
  markDirty()
  setStatus(`加了「${id}」（${res.file}），記得到「圖片」設定每格多大`)
  return id
}

$('#sheet-folder').addEventListener('change', (e) => { addFolder = e.target.value })
$('#sheet-add').addEventListener('click', async () => {
  if (await addSheetImage(addFolder)) renderSheets()
})

// ---- 拼多張圖

let stitchFrames = [] // [{ name, img, w, h }]

let stitchFolder = 'characters'
let stitchDone = null // 拼好之後要做的事（表單用：拼好直接當成某個動作的動畫）

$('#sheet-stitch').addEventListener('click', () => startStitch(addFolder))

/** 拼多張圖到 folder 這一類；done(sheet id, 格數) 是拼好之後要做的事，沒給的話照對話框的勾選去試播。 */
async function startStitch(folder, done) {
  stitchFolder = folder
  stitchDone = done || null
  $('#stitch-anim').closest('label').hidden = !!done
  const res = await api.pickFrames()
  if (!res || !res.ok) return showError(res)
  if (!res.frames.length) {
    setStatus(`選的圖都不能用：${res.bad.slice(0, 3).join('；')}`, 'dirty')
    return
  }
  stitchFrames = await Promise.all(res.frames.map((f) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ name: f.name, img, w: f.w, h: f.h })
    img.onerror = () => resolve(null)
    img.src = f.dataUrl
  })))
  stitchFrames = stitchFrames.filter(Boolean)
  const maxW = Math.max(...stitchFrames.map((f) => f.w))
  $('#stitch-name').value = res.base
  $('#stitch-cols').value = Math.max(1, Math.min(stitchFrames.length, 8, Math.floor(MAX_SIDE / (maxW + 4))))
  $('#stitch-error').textContent = res.bad.length ? `這幾張不能用，略過：\n${res.bad.join('\n')}` : ''
  drawStitch()
  $('#dlg-stitch').showModal()
}

/** 照目前的設定排好；回傳 { cellW, cellH, w, h }，太大的話回傳 error。 */
function stitchLayout() {
  const n = stitchFrames.length
  // 超過範圍的就用最接近的（填 200 格當成 64，不是變回 1）
  const within = (v, min, max, fallback) => (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback)
  const pad = within(Number($('#stitch-pad').value), 0, 16, 2)
  const cols = within(Number($('#stitch-cols').value), 1, 64, 1)
  const cellW = Math.max(...stitchFrames.map((f) => f.w)) + pad * 2
  const cellH = Math.max(...stitchFrames.map((f) => f.h)) + pad * 2
  const rows = Math.ceil(n / cols)
  const w = cellW * Math.min(cols, n)
  const h = cellH * rows
  const error = w > MAX_SIDE || h > MAX_SIDE ? `拼起來是 ${w}×${h}，超過 4096×4096：${w > MAX_SIDE ? '每列少放幾格' : '每列多放幾格'}，或分成兩張拼` : ''
  return { n, pad, cols: Math.min(cols, n), cellW, cellH, rows, w, h, error, align: $('#stitch-align').value }
}

function drawStitch() {
  const L = stitchLayout()
  const cv = $('#stitch-canvas')
  $('#stitch-info').textContent = `${L.n} 張（照檔名排），每格 ${L.cellW}×${L.cellH} px（最大的那張加上留白），拼起來 ${L.w}×${L.h} px。`
  $('#stitch-ok').disabled = !!L.error
  const err = $('#stitch-error')
  if (L.error) err.textContent = L.error
  else if (err.textContent.startsWith('拼起來')) err.textContent = ''
  cv.width = Math.min(L.w, MAX_SIDE)
  cv.height = Math.min(L.h, MAX_SIDE)
  const c = cv.getContext('2d')
  c.clearRect(0, 0, cv.width, cv.height)
  stitchFrames.forEach((f, i) => {
    const cx = (i % L.cols) * L.cellW
    const cy = Math.floor(i / L.cols) * L.cellH
    const x = cx + Math.floor((L.cellW - f.w) / 2)
    const y = L.align === 'bottom' ? cy + L.cellH - L.pad - f.h : cy + Math.floor((L.cellH - f.h) / 2)
    c.drawImage(f.img, x, y)
  })
  return L
}

for (const id of ['#stitch-cols', '#stitch-pad', '#stitch-align']) $(id).addEventListener('input', drawStitch)
$('#stitch-cancel').addEventListener('click', () => $('#dlg-stitch').close())
$('#stitch-ok').addEventListener('click', async () => {
  const L = drawStitch()
  if (L.error) return
  // 預覽的 canvas 只畫拼好的圖，格線另外畫在編輯畫面上，所以直接存它
  const url = $('#stitch-canvas').toDataURL('image/png')
  const name = safeId($('#stitch-name').value, 'frames')
  const res = await api.writeImage(name, url, stitchFolder)
  if (!res || !res.ok) {
    $('#stitch-error').textContent = (res && res.error) || '存不了'
    return
  }
  const id = uniqueSheetId(name)
  pack.sheets[id] = { file: res.file, frameW: L.cellW, frameH: L.cellH }
  if (L.align === 'bottom' && L.pad) pack.sheets[id].anchorY = L.pad // 腳底在格子下緣往上留白的地方
  image(res.file, { w: res.w, h: res.h, dataUrl: url })
  curSheet = id
  markDirty()
  $('#dlg-stitch').close()
  setStatus(`拼好了「${id}」（${res.file}）`)
  if (stitchDone) stitchDone(id, Math.min(L.n, MAX_FRAMES))
  else if ($('#stitch-anim').checked) {
    scratch = { sheet: id, from: 0, count: Math.min(L.n, MAX_FRAMES), fps: 8 }
    curSlot = 'scratch'
    showView('anims')
  } else showView('sheets')
})

// ---- 動畫

/** 動畫頁左邊打開的資料夾（key）；選到的那個動作所在的資料夾會自己打開。 */
const animOpen = new Set()

/** 縮排幾層（CSP 不准 style 屬性，用 element.style 設）。 */
function indent(e, depth) {
  e.style.paddingLeft = `${8 + depth * 16}px`
  return e
}

function renderAnims() {
  const list = $('#anim-list')
  list.textContent = ''
  const slots = animSlots()
  if (!slots.some((s) => s.key === curSlot)) curSlot = 'scratch'
  const cur = slots.find((s) => s.key === curSlot)
  if (cur && cur.folders) for (const f of cur.folders) animOpen.add(f.key)

  // 一個動作：縮圖、名字、幾格
  const item = (s, depth) => {
    const v = s.holder[s.name]
    const n = Array.isArray(v) ? v.length : 1
    const m = readSpec(Array.isArray(v) ? v[0] : v)
    const info = m.sheet ? sheetInfo(m.sheet) : null
    return indent(el('button', { type: 'button', class: s.key === curSlot ? 'on' : '', 'data-path': s.path, onclick: () => { curSlot = s.key; curVariant = 0; renderAnims() } },
      info && info.ready && m.frames.length ? thumb(info, m.frames[0], 36) : el('canvas', { width: 36, height: 36 }),
      el('span', { class: 'ed-item-text' }, el('span', { text: s.act || s.label }), el('small', { text: v ? `${m.frames.length} 格${n > 1 ? `，${n} 個版本` : ''}` : '還沒有' }))), depth)
  }
  // 照 folders 排成一棵樹
  const root = { kids: new Map(), items: [] }
  for (const s of slots) {
    if (!s.folders) {
      list.append(item(s, 0)) // 試播
      continue
    }
    let node = root
    for (const f of s.folders) {
      if (!node.kids.has(f.key)) node.kids.set(f.key, { f, kids: new Map(), items: [] })
      node = node.kids.get(f.key)
    }
    node.items.push(s)
  }
  const countOf = (node) => node.items.length + [...node.kids.values()].reduce((a, k) => a + countOf(k), 0)
  const draw = (node, depth, into) => {
    for (const k of node.kids.values()) {
      const open = animOpen.has(k.f.key)
      into.append(indent(el('button', { type: 'button', class: `ed-folder${open ? ' open' : ''}`, 'data-path': k.f.path, 'aria-expanded': String(open), onclick: () => {
        if (open) animOpen.delete(k.f.key)
        else animOpen.add(k.f.key)
        renderAnims()
      } },
      el('span', { class: 'ed-folder-arrow', text: open ? '▾' : '▸' }),
      el('span', { class: 'ed-folder-icon', text: open ? '📂' : '📁' }),
      el('span', { class: 'ed-item-text' }, el('span', { text: k.f.label }), el('small', { text: `${countOf(k)} 個動作` }))), depth))
      if (open) {
        draw(k, depth + 1, into)
        for (const s of k.items) into.append(item(s, depth + 1))
      }
    }
  }
  draw(root, 0, list)
  if (slots.length === 1) list.append(el('p', { class: 'hint', text: '角色、怪物的動作在「角色」「地圖」頁按「加上」新增；現在可以先用試播組動畫看看。' }))
  else list.prepend(el('div', { class: 'ed-row ed-folder-tools' },
    el('button', { type: 'button', class: 'btn small', text: '全部打開', onclick: () => {
      for (const s of slots) for (const f of s.folders || []) animOpen.add(f.key)
      renderAnims()
    } }),
    el('button', { type: 'button', class: 'btn small', text: '全部收起', onclick: () => {
      animOpen.clear()
      renderAnims()
    } })))
  renderAnimDetail()
}

function renderAnimDetail() {
  const box = $('#anim-detail')
  box.textContent = ''
  const slot = animSlots().find((s) => s.key === curSlot)
  if (!slot) return
  if (animReturn && slot.key !== 'scratch') {
    const back = animReturn
    box.append(el('div', { class: 'ed-row' }, el('button', { type: 'button', class: 'btn small', text: `回到${back.label}`, onclick: () => { animReturn = null; showView(back.view) } })))
  }
  const sheetIds = Object.keys(pack.sheets)
  if (!sheetIds.length) {
    box.append(el('p', { class: 'ed-empty', text: '先到「圖片」加一張圖，才能組動畫' }))
    return
  }
  const whole = slot.holder[slot.name]
  // 版本：同一個動作好幾個版本，播的時候隨機挑一個
  if (slot.key !== 'scratch' && whole) {
    const n = Array.isArray(whole) ? whole.length : 1
    const tabs = el('div', { class: 'ed-tabs' })
    for (let i = 0; i < n; i++) tabs.append(el('button', { type: 'button', class: i === curVariant ? 'on' : '', text: `版本 ${i + 1}`, onclick: () => { curVariant = i; renderAnimDetail() } }))
    tabs.append(el('button', { type: 'button', text: '＋ 加一個版本', disabled: n >= MAX_VARIANTS, onclick: () => {
      const cur = Array.isArray(whole) ? whole : [whole]
      cur.push(JSON.parse(JSON.stringify(cur[curVariant] || cur[0])))
      slot.holder[slot.name] = cur
      curVariant = cur.length - 1
      changedSlot(slot)
    } }))
    if (n > 1) {
      tabs.append(el('button', { type: 'button', text: '刪掉這個版本', onclick: () => {
        whole.splice(curVariant, 1)
        if (whole.length === 1) slot.holder[slot.name] = whole[0]
        curVariant = 0
        changedSlot(slot)
      } }))
    }
    box.append(el('div', { class: 'ed-row' }, el('h2', { text: slot.label }), tabs), el('p', { class: 'ed-note', text: n > 1 ? '好幾個版本的話播的時候隨機挑一個（攻擊、被打這種每次挑一次；站著、走路每播完一輪換一次）。' : '同一個動作可以有好幾個版本，播的時候隨機挑一個。' }))
  } else box.append(el('h2', { text: slot.label }))

  let spec = slotSpec(slot)
  const m = readSpec(spec)
  if (!m.sheet || !pack.sheets[m.sheet]) m.sheet = m.sheet && pack.sheets[m.sheet] ? m.sheet : sheetIds[0]
  const info = sheetInfo(m.sheet)
  /** 改了 m：寫回去（試播還沒有的話先建一個）。 */
  const commit = () => {
    if (!spec) {
      spec = {}
      slot.holder[slot.name] = spec
    }
    writeSpec(spec, m)
    changedSlot(slot)
  }

  // 圖片、時間
  const sheetSel = el('select', { onchange: (e) => { m.sheet = e.target.value; m.frames = []; m.delays = m.delays ? [] : null; commit() } },
    sheetOptions(m.sheet))
  const fpsIn = el('input', { type: 'number', value: m.fps, min: 1, max: 30, disabled: !!m.delays })
  fpsIn.addEventListener('change', () => {
    m.fps = Math.max(1, Math.min(30, Math.round(Number(fpsIn.value)) || 8))
    commit()
  })
  const useDelays = el('input', { type: 'checkbox', checked: !!m.delays })
  useDelays.addEventListener('change', () => {
    if (useDelays.checked) m.delays = m.frames.map(() => Math.round(1000 / m.fps))
    else {
      const avg = m.delays && m.delays.length ? m.delays.reduce((a, b) => a + b, 0) / m.delays.length : 125
      m.fps = Math.max(1, Math.min(30, Math.round(1000 / avg)))
      m.delays = null
    }
    commit()
  })
  box.append(el('div', { class: 'ed-row' },
    el('label', { class: 'ed-inline' }, '圖片', sheetSel),
    el('label', { class: 'ed-inline' }, '每秒', fpsIn, '格'),
    el('label', { class: 'ed-inline' }, useDelays, '每一格自己設停多久（毫秒）')))
  if (!info || !info.ready) {
    box.append(el('p', { class: 'ed-error', text: (info && info.im && info.im.error) || '圖片載入中…' }))
    return
  }

  // 左邊整張圖（點格子加到最後面），右邊預覽
  const grid = el('div', { class: 'ed-anim-grid' })
  const pickBox = el('div', { class: 'ed-canvas-box pick' })
  const addFrame = (f) => {
    if (m.frames.length >= MAX_FRAMES) {
      setStatus(`一個動畫最多 ${MAX_FRAMES} 格`, 'dirty')
      return
    }
    m.frames.push(f)
    if (m.delays) m.delays.push(m.delays.length ? m.delays[m.delays.length - 1] : Math.round(1000 / m.fps))
    commit()
  }
  const left = el('div', { class: 'field' }, el('p', { class: 'ed-note', text: '點格子加到動畫的最後面（同一格可以點好幾次）。' }), pickBox)
  const pv = el('canvas', { width: 260, height: 260, id: 'anim-preview' })
  const playBtn = el('button', { type: 'button', class: 'btn small', text: preview.playing ? '⏸ 暫停' : '▶ 播放', onclick: () => {
    const now = performance.now()
    if (preview.playing) preview.pausedAt = (now - preview.start) / 1000
    else preview.start = now - preview.pausedAt * 1000
    preview.playing = !preview.playing
    renderAnimDetail()
  } })
  const dirSel = el('div', { class: 'ed-tabs' }, [[1, '面向右'], [-1, '面向左']].map(([d, t]) =>
    el('button', { type: 'button', class: preview.dir === d ? 'on' : '', text: t, onclick: () => { preview.dir = d; renderAnimDetail() } })))
  const zoomSel = el('div', { class: 'ed-tabs' }, [1, 2, 3, 4].map((z) =>
    el('button', { type: 'button', class: preview.zoom === z ? 'on' : '', text: `${z}×`, onclick: () => { preview.zoom = z; renderAnimDetail() } })))
  const dur = m.frames.length ? durationOf(m) : 0
  const right = el('div', { class: 'ed-preview' },
    el('div', { class: 'ed-canvas-box' }, pv),
    el('div', { class: 'ed-row' }, playBtn, dirSel),
    el('div', { class: 'ed-row' }, el('span', { class: 'ed-note', text: '放大' }), zoomSel),
    el('p', { class: 'ed-note', id: 'anim-preview-info', text: m.frames.length ? `${m.frames.length} 格，播一輪 ${dur.toFixed(2)} 秒` : '還沒有格子' }),
    el('p', { class: 'ed-note', text: '綠線是腳底：桌面上、冒險視窗裡都是把腳底對齊地面。「面向」是程式要牠面向哪邊，圖的方向不對就到「圖片」勾「圖是面向左邊的」。' }))
  grid.append(left, right)
  box.append(grid)

  // 格子一格一格排成一條
  const strip = el('div', { class: 'ed-frames', id: 'anim-strip' })
  m.frames.forEach((f, i) => {
    const tools = el('div', { class: 'ed-frame-tools' },
      el('button', { type: 'button', title: '往前', text: '◀', disabled: i === 0, onclick: () => swap(i, i - 1) }),
      el('button', { type: 'button', title: '拿掉', text: '✕', onclick: () => {
        m.frames.splice(i, 1)
        if (m.delays) m.delays.splice(i, 1)
        commit()
      } }),
      el('button', { type: 'button', title: '往後', text: '▶', disabled: i === m.frames.length - 1, onclick: () => swap(i, i + 1) }))
    const chip = el('div', { class: 'ed-frame' }, thumb(info, f, 48), el('span', { text: `#${f}` }))
    if (m.delays) {
      const d = el('input', { type: 'number', value: m.delays[i], min: 10, max: 5000, title: '這一格停幾毫秒' })
      d.addEventListener('change', () => {
        m.delays[i] = Math.max(10, Math.min(5000, Math.round(Number(d.value)) || 100))
        commit()
      })
      chip.append(d)
    }
    chip.append(tools)
    strip.append(chip)
  })
  function swap(a, b) {
    ;[m.frames[a], m.frames[b]] = [m.frames[b], m.frames[a]]
    if (m.delays) [m.delays[a], m.delays[b]] = [m.delays[b], m.delays[a]]
    commit()
  }
  box.append(el('div', { class: 'card' },
    el('div', { class: 'ed-row' }, el('h2', { text: `動畫的格子（${m.frames.length}/${MAX_FRAMES}）` }),
      el('button', { type: 'button', class: 'btn small', text: '整張圖照順序', onclick: () => {
        m.frames = range(0, Math.min(info.count, MAX_FRAMES))
        if (m.delays) m.delays = m.frames.map(() => Math.round(1000 / m.fps))
        commit()
      } }),
      el('button', { type: 'button', class: 'btn small', text: '全部清掉', disabled: !m.frames.length, onclick: () => {
        m.frames = []
        if (m.delays) m.delays = []
        commit()
      } })),
    m.frames.length ? strip : el('p', { class: 'ed-note', text: '在上面的圖點格子加進來' })))

  animModel = { m, info }
  requestAnimationFrame(() => {
    pickBox.append(sheetCanvas(info, fitZoom('auto', info.w, Math.max(160, pickBox.clientWidth - 4)), m.frames, addFrame))
  })
  applyMarks()
}

// 預覽一直播：只畫動畫那一頁的預覽 canvas
let animModel = null
let lastIndex = -1
function tick(now) {
  requestAnimationFrame(tick)
  if (view !== 'anims' || !animModel) return
  const cv = document.getElementById('anim-preview')
  if (!cv) return
  const { m, info } = animModel
  const c = cv.getContext('2d')
  c.clearRect(0, 0, cv.width, cv.height)
  const groundY = cv.height - 30
  c.strokeStyle = 'rgba(20, 170, 150, 0.9)'
  c.lineWidth = 1
  c.beginPath()
  c.moveTo(10, groundY + 0.5)
  c.lineTo(cv.width - 10, groundY + 0.5)
  c.stroke()
  if (!m.frames.length) return
  const t = preview.playing ? (now - preview.start) / 1000 : preview.pausedAt
  const i = frameIndex(m, t)
  // 放大後放不下的話縮小一點，整隻都看得到
  const k = Math.min(preview.zoom, (groundY - 10) / info.frameH, (cv.width - 20) / info.frameW)
  drawFrameAt(c, info, m.frames[i], cv.width / 2, groundY, k, preview.dir)
  if (i !== lastIndex) {
    lastIndex = i
    $$('#anim-strip .ed-frame').forEach((x, j) => x.classList.toggle('now', j === i))
  }
}
requestAnimationFrame(tick)

// ---------------------------------------------------------------- 管理：裝好的造型包、原本的地圖和角色

let skins = null // 主程序給的（main.js 的 skinsWindowState）

function setSkins(s) {
  if (!s) return
  skins = s
  $('#restart').hidden = !s.skins.changed
  if (view === 'installed') renderInstalled()
  else if (view === 'builtin') renderBuiltin()
  else if (view === 'start') renderStart()
  renderPackPick()
}

function fmtBytes(n) {
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

/** 裝好的造型包：開關（啟用停用）、編輯、複製、匯出、刪掉；有問題的列出哪裡不對。 */
function renderInstalled() {
  if (!skins) return
  const box = $('#skin-list')
  box.textContent = ''
  const list = skins.skins.list
  if (!list.length) {
    box.append(el('p', { class: 'hint', text: '還沒有裝任何造型包。' }))
    return
  }
  for (const p of list) {
    const parts = [p.author ? `作者：${p.author}` : '', `${p.maps} 張地圖`, `${p.characters} 個角色`, p.bytes ? fmtBytes(p.bytes) : '']
    const status = !p.ok ? '⚠️ 有問題，沒有載入' : p.enabled && !p.loaded ? '重新啟動後載入' : !p.enabled && p.loaded ? '重新啟動後停用' : p.enabled ? '使用中' : '停用'
    const toggle = el('input', { type: 'checkbox', checked: p.enabled, disabled: !p.ok })
    toggle.addEventListener('change', async () => {
      const rest = skins.config.disabledPacks.filter((x) => x !== p.id)
      const res = await api.updateSkins({ disabledPacks: toggle.checked ? rest : [...rest, p.id] })
      if (res) setSkins(res.state)
    })
    const item = el('div', { class: `skin-item${p.ok ? '' : ' bad'}${p.enabled ? '' : ' off'}` },
      el('div', { class: 'skin-head' },
        el('label', { class: 'check' }, toggle, el('span', {}, el('strong', { text: p.name }), el('small', { text: `${parts.filter(Boolean).join('・')}・${status}` }))),
        el('div', { class: 'ed-item-buttons' },
          el('button', { type: 'button', class: `btn small${p.id === packId ? ' primary' : ''}`, text: p.id === packId ? '編輯中' : '編輯', onclick: () => editPack(p.id, $('#skin-result')) }),
          el('button', { type: 'button', class: 'btn small', text: '複製', onclick: () => openNameDialog({ kind: 'copy', src: p.id, name: p.name }) }),
          el('button', { type: 'button', class: 'btn small', text: '匯出', onclick: () => exportPack(p.id, $('#skin-result')) }),
          el('button', { type: 'button', class: 'btn small danger', text: '刪掉', onclick: async () => {
            const res = await api.removeSkin(p.id)
            if (res && res.state) setSkins(res.state)
          } }))))
    const msgs = (p.ok ? [] : p.errors).concat(p.warnings || []).slice(0, 6)
    if (msgs.length) item.append(el('ul', { class: 'skin-errors' }, msgs.map((m) => el('li', { text: m }))))
    box.append(item)
  }
}

function showImportResult(res, note = '') {
  const out = $('#skin-result')
  if (!res || res.canceled) out.textContent = ''
  else if (res.ok && res.same) out.textContent = `「${(res.info && res.info.name) || res.id}」已經裝好了，選的就是裝好的那一個，不用再匯入。${note}`
  else if (res.ok) out.textContent = `${res.replaced ? '換成新版的' : '匯入了'}「${(res.info && res.info.name) || res.id}」，重新啟動後生效。${note}`
  else out.textContent = `沒有匯入：${(res.errors || []).slice(0, 3).join('；')}${(res.errors || []).length > 3 ? '（還有別的）' : ''}`
  if (res && res.state) setSkins(res.state)
}
$('#skin-import').addEventListener('click', async () => showImportResult(await api.importSkin()))

// 把 .pawpack、.zip 或造型包資料夾拖進視窗（哪一頁都可以）：匯入，切到「已安裝的造型包」看結果
// 只理會拖進來的是檔案的（拖文字、圖片元素不理）；dragenter／dragleave 會在每個子元素觸發，用計數判斷還在不在視窗裡
let dragDepth = 0
const hasFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
const dropHint = (on) => { $('#drop-hint').hidden = !on }
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth++
  dropHint(true)
})
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
})
document.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) dropHint(false)
})
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return // 在欄位裡拖文字：交給瀏覽器照平常移動
  e.preventDefault()
  dragDepth = 0
  dropHint(false)
  const files = e.dataTransfer ? [...e.dataTransfer.files] : []
  if (!files.length) return
  showView('installed')
  $('#skin-result').textContent = '匯入中'
  showImportResult(await api.importDropped(files[0]), files.length > 1 ? '一次只匯入一個，其他的再拖一次。' : '')
})
$('#skin-folder').addEventListener('click', () => api.openSkinsFolder())

// 範例造型包：裝進來（已經裝了的話主程序會先問）、匯出到資料夾看檔案怎麼寫
$('#example-install').addEventListener('click', async () => {
  const res = await api.installExample()
  const out = $('#example-result')
  if (!res || res.canceled) out.textContent = ''
  else if (res.ok) out.textContent = `${res.replaced ? '換回原本的' : '裝好了'}「範例造型包」，重新啟動後就能在設定選它的角色、在冒險打「後院」。`
  else out.textContent = `沒有裝好：${(res.errors || []).slice(0, 3).join('；')}`
  if (res && res.state) setSkins(res.state)
})
$('#example-export').addEventListener('click', async () => {
  const res = await api.exportExample()
  const out = $('#example-result')
  if (!res || res.canceled) out.textContent = ''
  else if (res.ok) out.textContent = `匯出到 ${res.dir}，裡面的「說明.md」寫了每一個欄位的意思。`
  else out.textContent = res.error || '沒有匯出'
})
$('#relaunch').addEventListener('click', () => api.relaunch())

// 原本角色的縮圖（同設定視窗的 mascotThumb）
const thumbCache = new Map()
function builtinThumb(id) {
  if (!thumbCache.has(id)) {
    const px = Math.round(38 * Math.max(1, window.devicePixelRatio || 1))
    let url = null
    try {
      url = id === 'crab' ? window.CrabArt.renderIcon(px) : id === 'bird' ? window.BirdArt.renderIcon(px) : window.MascotArt[id].renderIcon(px)
    } catch (_) { /* 畫不出來就只顯示名字 */ }
    thumbCache.set(id, url)
  }
  return thumbCache.get(id)
}

/**
 * 原本的地圖和角色：一張地圖一區，地圖的開關，底下是這張地圖的角色（按一下關掉、再按一下打開）。
 * 至少要留一隻看得到的角色，造型包的角色也算：有造型包的角色的話原本的可以全部關掉。
 */
function renderBuiltin() {
  if (!skins) return
  const ct = skins.content
  const hidM = skins.config.hiddenMascots
  const hidR = skins.config.hiddenRegions
  const shown = ct.regions.flatMap((r) => r.mascots.map((m) => m.id)).filter((id) => !ct.hidden.mascots.includes(id))
  const total = shown.length + ct.packMascots // 看得到的角色（原本的加上造型包的）
  const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const send = async (patch) => {
    const res = await api.updateSkins(patch)
    if (res) setSkins(res.state)
  }
  const box = $('#content-list')
  box.textContent = ''
  for (const r of ct.regions) {
    const regionOff = hidR.includes(r.id)
    const shownHere = r.mascots.filter((m) => shown.includes(m.id)).length
    const input = el('input', { type: 'checkbox', checked: !regionOff, disabled: !regionOff && total - shownHere <= 0 })
    input.addEventListener('change', () => send({ hiddenRegions: toggle(hidR, r.id) }))
    const row = el('div', { class: 'content-mascots' })
    for (const m of r.mascots) {
      const on = !ct.hidden.mascots.includes(m.id)
      const url = builtinThumb(m.id)
      row.append(el('button', {
        type: 'button',
        class: `content-mascot${on ? ' on' : ''}`,
        'aria-pressed': String(on),
        disabled: regionOff || (on && total <= 1),
        title: regionOff ? '地圖關掉了' : on ? (total <= 1 ? '至少要留一隻角色' : '按一下藏起來') : '按一下打開',
        onclick: () => send({ hiddenMascots: toggle(hidM, m.id) }),
      }, url ? el('img', { src: url, alt: '', width: 38, height: 38 }) : null, el('span', { text: m.name }), el('small', { text: on ? '顯示' : '藏起來' })))
    }
    box.append(el('div', { class: `content-region${regionOff ? ' off' : ''}` },
      el('label', { class: 'check' }, input, el('span', {}, el('strong', { text: r.name }),
        el('small', { text: regionOff ? '關掉了：地圖和角色都藏起來' : `${r.mascots.length} 隻角色・${r.mascots.map((m) => m.name).join('、')}` }))),
      row))
  }
  $('#content-hint').textContent = '關掉的不會出現在桌面、角色列表、探險、地圖和圖鑑；等級、裝備、圖鑑都留著，打開就回來。關掉地圖，那張地圖的角色也會一起藏起來。\n' +
    `至少要留一隻角色，造型包的角色也算${ct.packMascots ? `（現在有 ${ct.packMascots} 個造型包角色，原本的可以全部關掉）` : '（現在沒有造型包的角色，原本的至少要留一隻）'}。原本的全部關掉之後，造型包又都刪掉或停用的話，螃蟹會自己回來。`
}

api.onSkinsState(setSkins)
api.skinsState().then(setSkins)

// ---------------------------------------------------------------- 新增、複製、編輯、匯出

/** skins 裡還沒用過的 id（base、base-2、base-3……）。 */
function freeId(base) {
  const used = new Set(((skins && skins.skins.list) || []).map((p) => p.id))
  const b = safeId(base, 'my-pack').replace(/_/g, '-').slice(0, 28)
  let id = b
  for (let i = 2; used.has(id); i++) id = `${b}-${i}`
  return id
}

let dlgMode = null // { kind: 'new' } | { kind: 'copy', src, name }

/** 新增、複製共用一個小視窗：取名字（id 自動產生，也可以改）。 */
function openNameDialog(mode) {
  dlgMode = mode
  const copy = mode.kind === 'copy'
  $('#new-title').textContent = copy ? `複製「${mode.name}」` : '新增造型包'
  $('#new-note').textContent = copy
    ? '複製出來的是另一個造型包（新的 id），地圖、角色、進度都跟原本的分開；一開始是停用的，做好了在「已安裝的造型包」打開。'
    : '會直接建在 Pawformance 的造型包資料夾裡，做好了重新啟動就能用。'
  $('#new-author-row').hidden = copy
  $('#new-name').value = copy ? `${mode.name}（複製）`.slice(0, 30) : ''
  $('#new-id').value = copy ? freeId(mode.src) : ''
  $('#new-id').dataset.touched = copy ? '1' : ''
  $('#new-author').value = ''
  $('#new-error').textContent = ''
  $('#dlg-new').showModal()
  $('#new-name').focus()
}

async function editPack(id, errBox) {
  const res = await api.editPack(id)
  if (res && res.ok) load(res)
  else showError(res, errBox)
}

async function exportPack(id, errBox) {
  const res = await api.exportPack(id)
  if (res && res.ok) {
    if (errBox) errBox.textContent = `存成 ${res.file}`
    else setStatus(`存成 ${res.file}`)
  } else showError(res, errBox)
}

$('#new-name').addEventListener('input', () => {
  // 名字是英文的話順便幫忙填 id
  const idIn = $('#new-id')
  if (!idIn.dataset.touched) idIn.value = safeId($('#new-name').value, '').replace(/_/g, '-')
})
$('#new-id').addEventListener('input', (e) => { e.target.dataset.touched = '1' })
$('#new-cancel').addEventListener('click', () => $('#dlg-new').close())
$('#new-ok').addEventListener('click', async () => {
  const info = { name: $('#new-name').value.trim(), id: $('#new-id').value.trim(), author: $('#new-author').value.trim() }
  if (!info.name) return void ($('#new-error').textContent = '要填名字')
  if (!info.id) info.id = freeId(info.name)
  if (!PACK_ID.test(info.id)) return void ($('#new-error').textContent = 'id 只能用小寫英文、數字和 -（第一個字是英文或數字）')
  const res = dlgMode && dlgMode.kind === 'copy' ? await api.copyPack(dlgMode.src, info) : await api.newPack(info)
  if (res && res.ok) {
    $('#dlg-new').close()
    load(res)
  } else showError(res, $('#new-error'))
})
// 對話框裡按 Enter：新增的就當作按「建立」，其他的不要直接關掉
for (const f of $$('.ed-dialog form')) {
  f.addEventListener('submit', (e) => {
    e.preventDefault()
    if (f.closest('#dlg-new')) $('#new-ok').click()
  })
}

/** 「開始編輯」：新增，或從裝好的挑一個來編。 */
function renderStart() {
  const box = $('#start-list')
  box.textContent = ''
  const list = (skins && skins.skins.list) || []
  if (!list.length) box.append(el('p', { class: 'ed-note', text: '還沒有裝任何造型包。' }))
  for (const p of list) {
    box.append(el('button', { type: 'button', onclick: () => editPack(p.id, $('#welcome-error')) },
      el('span', { class: 'ed-item-text' }, el('span', { text: p.name }), el('small', { text: `${p.id}${p.ok ? '' : '・有問題，沒有載入'}${p.enabled ? '' : '・停用'}` }))))
  }
}

$('#btn-new').addEventListener('click', () => openNameDialog({ kind: 'new' }))
$('#btn-copy').addEventListener('click', () => { if (pack) openNameDialog({ kind: 'copy', src: packId, name: pack.name || packId }) })
$('#btn-export').addEventListener('click', () => { if (pack) exportPack(packId) })
$('#start-new').addEventListener('click', () => openNameDialog({ kind: 'new' }))
$('#btn-save').addEventListener('click', save)
// 上面的「⚠ N 個問題」：到基本資料看清單
$('#btn-check').addEventListener('click', () => {
  showView('info')
  $('#info-check').scrollIntoView({ block: 'start', behavior: 'smooth' })
})
$('#btn-folder').addEventListener('click', () => api.showFolder())
for (const b of $$('.ed-nav button')) b.addEventListener('click', () => showView(b.dataset.view))
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && (e.key === 's' || e.key === 'S')) {
    e.preventDefault()
    if (pack) save()
  }
})
window.addEventListener('resize', () => refresh())

// 標題列（右上角的縮小、關閉按鈕）的顏色跟著明亮／黑暗（同設定視窗）
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
function sendTheme() {
  const t = document.documentElement.dataset.theme
  api.setTitleBarTheme(t === 'light' || t === 'dark' ? t : systemDark.matches ? 'dark' : 'light')
}
systemDark.addEventListener('change', sendTheme)
sendTheme()

// 開發時用 --dev-editor-open 打開的、或視窗重新整理：主程序記得正在編哪一個。
// 等頁面上的 script 都載入（editor-forms.js 在後面）才開始，不然主程序回得太快時表單的東西還不存在
document.addEventListener('DOMContentLoaded', () => {
  api.onOpened(load)
  api.onClosed(unload)
  api.current().then((res) => { if (res && res.ok) load(res) })
  showView('installed')
})
