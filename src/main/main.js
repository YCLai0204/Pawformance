'use strict'

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, dialog, nativeImage, powerMonitor, nativeTheme } = require('electron')
const { execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { Metrics } = require('./metrics')
const { WindowWatcher } = require('./window-watcher')
const { KeyWatcher } = require('./key-watcher')
const { createCrabIcon } = require('./tray-icon')
const { createAdventure } = require('./adventure')
const skins = require('./skins')
const { createSkinEditor } = require('./skin-editor')

const APP_NAME = 'Pawformance'       // 設定資料夾、開機啟動的登錄檔項目、單一執行個體鎖都用這個
const APP_LABEL = '爪印 Pawformance' // 畫面上看到的名字：視窗標題、小圖示的提示、選單
// 改名前用過的名字（新的在前）：設定資料夾還沒有設定檔時，從第一個有的複製一份過來；
// 舊名字的開機啟動項目也會清掉，免得開機時舊版 exe 也跟著跑起來
const LEGACY_NAMES = ['Monitor-CPU', 'crab-monitor']

// 設定資料夾固定叫 Pawformance，不隨 package.json 的 name 或打包工具的預設而變。
// 單一執行個體鎖也是跟著這個資料夾走，所以要在 requestSingleInstanceLock 之前設定。
app.setName(APP_NAME)
app.setPath('userData', path.join(app.getPath('appData'), APP_NAME))

// ---------------------------------------------------------------- 繪圖方式

/**
 * 吉祥物是一片透明視窗，每畫一格 Windows 都要重新合成整片視窗。用顯示卡畫的話，內建顯示卡
 * 光這個程式就要用掉約一成的 GPU；改成用 CPU 畫（關掉硬體加速），GPU 大約再省一半，
 * 代價是 CPU 多用一點（20 個邏輯核心的桌機上大約半顆核心）。
 *
 * 'auto' 依邏輯核心數決定：核心夠多 CPU 多用一點感覺不到，就省 GPU；核心少（入門款筆電）就用顯示卡。
 * 硬體加速只能在程式啟動前決定，所以這裡先直接讀設定檔，改了要重新啟動才會生效。
 */
const RENDER_AUTO_MIN_CORES = 8

function readRenderModeEarly() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8'))
    return ['auto', 'cpu', 'gpu'].includes(raw.renderMode) ? raw.renderMode : 'auto'
  } catch (_) {
    return 'auto'
  }
}

function decideRender(mode) {
  const cores = os.cpus().length
  const auto = cores >= RENDER_AUTO_MIN_CORES ? 'cpu' : 'gpu'
  return { mode, cores, auto, active: mode === 'auto' ? auto : mode, minCores: RENDER_AUTO_MIN_CORES }
}

const startupRender = decideRender(readRenderModeEarly())
if (startupRender.active === 'cpu') app.disableHardwareAcceleration()

const BAR_HEIGHT = 360 // 視窗高度：吉祥物 + 上方的數值氣泡 + 被拖起來或小鳥飛起來的空間

const DEFAULTS = {
  source: 'cpu',          // 'cpu' | 'gpu' | 'max'
  showLabel: true,
  labelCpu: true,         // 數值標籤上要顯示哪些：CPU、GPU 使用率、記憶體、顯示卡記憶體、溫度、電池、下載、上傳速度
  labelGpu: true,
  labelMem: false,
  labelVram: false,
  labelTemp: true,
  labelBattery: false,
  labelDown: false,
  labelUp: false,
  scale: 1,
  displayId: null,        // null = 主螢幕
  startOnLogin: false,
  mascot: 'crab',         // MASCOTS 裡的其中一個
  roamScreen: false,      // 可以在整個畫面活動（每種吉祥物都適用）；關掉就只在底下的工具列上
  perchWindows: true,     // 整個畫面活動時可以到其他視窗上（小鳥停標題列、螃蟹爬上去）
  typingFx: true,         // 一直打字的時候，吉祥物也拿出一個鍵盤亂拍
  sleepIdle: true,        // 太久沒碰鍵盤滑鼠，吉祥物就去睡覺
  mousePlay: true,        // 看影片、寫文件這類休閒的時候，偶爾跟游標玩一下（玩遊戲時不會）
  showCrab: true,         // 在桌面（工具列上）顯示吉祥物
  showTray: true,         // 小圖示直接顯示在時鐘旁邊；關掉的話收進 ^ 裡面（圖示一直都在，才找得到設定）
  showHistory: true,      // 設定視窗最上面每一項底下畫最近 5 分鐘的小折線圖
  renderMode: 'auto',     // 繪圖方式：'auto' 依核心數自動選 | 'cpu' 省 GPU（關掉硬體加速）| 'gpu' 用顯示卡；重新啟動才生效
  promotedTrayPaths: [],  // 已經自動設成「直接顯示在右下角」過的 exe 路徑
  salmonEgg: null,        // 彩蛋：黑熊吃掉鮭魚後留下的魚卵 { hatchAt: 孵化時間(ms), x: 螢幕座標 | null }，孵化前不能選鮭魚
  rpgEnabled: true,       // 冒險模式：桌面上那隻在背景升級、打怪，閒著的去探險挖寶（見 adventure.js）；關掉就完全不跑
  hiddenMascots: [],      // 關掉不顯示的角色（設定視窗的「造型包」分頁）：不出現在桌面、角色列表、探險；進度留著
  hiddenRegions: [],      // 關掉不顯示的地圖：那張地圖的角色也一起藏起來
  disabledPacks: [],      // 停用的造型包 id（裝好的造型包預設都啟用；改了要重新啟動才生效）
}

// 有哪些吉祥物。新增動物時加在這裡，畫法與動作寫在 renderer，設定視窗的說明寫在 settings.js 的 MASCOTS
const MASCOTS = ['crab', 'bird', 'bear', 'spoonbill', 'turtle', 'pangolin', 'salmon', 'dolphin']
// 水生動物不會到其他視窗上，選牠們的時候不用盯著其他視窗
const NO_WINDOW_MASCOTS = ['turtle', 'salmon', 'dolphin']
// 系統匣圖示：螃蟹跟著負載變色、小鳥搖頭動畫，其他動物用 window.MascotArt[id].renderIcon 畫一張固定的
const STATIC_TRAY_MASCOTS = MASCOTS.filter((id) => id !== 'crab' && id !== 'bird')

// 冒險模式的資料（地圖、每隻屬於哪張地圖），關掉角色、地圖的時候要用
const D = require('../renderer/rpg-data')
// 網速、記憶體大小、電池的寫法（右下角小圖示的提示用，跟設定視窗、數值標籤同一份）
const Format = require('../renderer/format')

/** 造型包的角色（id 是「造型包 id:角色 id」）。 */
const isPackMascot = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,31}:[a-z0-9][a-z0-9_-]{0,39}$/.test(id)

/** 這次啟動載入的造型包角色。 */
function packMascots() {
  return skinState.packs.flatMap((p) => p.characters.map((c) => c.id))
}

/** 造型包的角色（這次有載入的）。 */
function packChar(id) {
  for (const p of skinState.packs) for (const c of p.characters) if (c.id === id) return c
  return null
}

/** 造型包的角色能不能在整個畫面活動：走路型要有 climb 的圖，飛行型、游泳型都可以（docs/skins.md「解鎖的動作」）。 */
function packCanRoam(id) {
  const c = packChar(id)
  return !!c && (c.move === 'fly' || c.move === 'swim' || (c.move === 'walk' && !!c.anims.climb))
}

/** 會不會到其他視窗上：水生動物（原本的和造型包游泳型的）不會。 */
function goesOnWindows(id) {
  if (NO_WINDOW_MASCOTS.includes(id)) return false
  if (!isPackMascot(id)) return true
  const c = packChar(id)
  return packCanRoam(id) && c.move !== 'swim'
}

/** 可以選的吉祥物：原本的加上造型包的。 */
function allMascots() {
  return MASCOTS.concat(packMascots())
}

/** 不重複、都認得的 id 清單。 */
const idList = (known) => (v) => Array.isArray(v) && v.every((x) => known.includes(x)) && new Set(v).size === v.length

/** 實際藏起來的角色和地圖：關掉的角色，加上關掉的地圖的角色。c 沒給就是現在的設定。 */
function hiddenSets(c = config) {
  const regions = (c.hiddenRegions || []).filter((r) => D.REGIONS[r])
  const mascots = new Set((c.hiddenMascots || []).filter((id) => MASCOTS.includes(id)))
  for (const id of MASCOTS) if (D.MASCOTS[id] && regions.includes(D.MASCOTS[id].region)) mascots.add(id)
  return { mascots: [...mascots], regions }
}

/** 看得到的角色：原本的（照 MASCOTS 的順序）加上這次載入的造型包角色。有造型包的角色的話，原本的可以全部關掉。 */
function visibleMascots(c = config) {
  const hidden = hiddenSets(c).mascots
  return MASCOTS.filter((id) => !hidden.includes(id)).concat(packMascots())
}

/**
 * 一隻看得到的都沒有（原本的全關了、造型包又都拿掉或停用）：螃蟹回來（只有螃蟹，其他關掉的照舊）。
 * 桌面上這隻看不到的話換成看得到的第一隻。啟動時讀完造型包才知道，所以在 loadSkins 最後做。
 */
function ensureVisibleMascot() {
  if (!visibleMascots().length) {
    const region = D.MASCOTS.crab.region
    if (config.hiddenRegions.includes(region)) {
      // 整張地圖關掉的：打開地圖，同一張地圖的其他角色改成一隻一隻關，才會只有螃蟹回來
      config.hiddenRegions = config.hiddenRegions.filter((r) => r !== region)
      const others = MASCOTS.filter((id) => id !== 'crab' && D.MASCOTS[id] && D.MASCOTS[id].region === region)
      config.hiddenMascots = [...new Set(config.hiddenMascots.concat(others))]
    }
    config.hiddenMascots = config.hiddenMascots.filter((id) => id !== 'crab')
    saveConfig()
  }
  if (!visibleMascots().includes(config.mascot)) config.mascot = firstVisibleMascot()
}

/** 換成看得到的第一隻（現在這隻被藏起來的時候）；魚卵還沒孵化的鮭魚跳過。 */
function firstVisibleMascot(c = config) {
  const list = visibleMascots(c)
  return list.find((id) => !(id === 'salmon' && c.salmonEgg)) || list[0] || DEFAULTS.mascot
}

// 設定視窗送來的值要先檢查，壞掉的值不能寫進設定檔
const isBool = (v) => typeof v === 'boolean'
const SETTING_RULES = {
  source: (v) => ['cpu', 'gpu', 'max'].includes(v),
  mascot: (v) => allMascots().includes(v) && !(v === 'salmon' && config.salmonEgg) && !hiddenSets().mascots.includes(v), // 魚卵還沒孵化不能選鮭魚；藏起來的不能選
  roamScreen: isBool,
  renderMode: (v) => ['auto', 'cpu', 'gpu'].includes(v),
  scale: (v) => typeof v === 'number' && v >= 0.5 && v <= 2,
  displayId: (v) => v === null || screen.getAllDisplays().some((d) => d.id === v),
  perchWindows: isBool,
  typingFx: isBool,
  sleepIdle: isBool,
  mousePlay: isBool,
  showLabel: isBool,
  labelCpu: isBool,
  labelGpu: isBool,
  labelMem: isBool,
  labelVram: isBool,
  labelTemp: isBool,
  labelBattery: isBool,
  labelDown: isBool,
  labelUp: isBool,
  showCrab: isBool,
  showTray: isBool,
  showHistory: isBool,
  startOnLogin: isBool,
  rpgEnabled: isBool,
  hiddenMascots: idList(MASCOTS),
  hiddenRegions: idList(D.BUILTIN_REGIONS),
  disabledPacks: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && skins.PACK_ID.test(x)) && new Set(v).size === v.length,
}

// 系統匣圖示每 5% 一種顏色；Windows 在 100% / 150% / 200% 縮放下分別要 16 / 24 / 32px
const TRAY_BUCKETS = Array.from({ length: 21 }, (_, i) => i * 5)
const TRAY_SCALES = [[1, 16], [1.5, 24], [2, 32]]
// 右下角的小鳥是搖頭動畫（桌面上的小鳥不搖頭）：一個搖頭週期畫成幾張，依負載換張的速度
const BIRD_FRAMES = 8
const BIRD_CYCLES_PER_SEC = [0.6, 2.5] // 0% 與 100% 負載時每秒搖幾個週期

// 圖示第一次出現後 Explorer 才會建立它的紀錄，所以分幾次、越等越久去找
const PROMOTE_RETRY_MS = [1500, 3000, 6000, 12000, 20000]
const CURSOR_POLL_MS = 100 // 多久讀一次游標位置（滑鼠鉤子收不到移動時的備案，見 startCursorPoll）
const IDLE_POLL_MS = 2000  // 多久讀一次使用者閒置了多久（太久沒動作吉祥物就去睡覺）

// 「跟滑鼠玩」只在前景是這些休閒程式的時候（程式名稱，不含 .exe，小寫）：瀏覽器、影片播放器、音樂、
// Office / WPS、記事本與文字編輯器、PDF、檔案總管、聊天。不在清單裡的一律不玩，遊戲不會被誤認
const LEISURE_APPS = new Set([
  'chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'whale', 'arc',
  'vlc', 'potplayer', 'potplayer64', 'potplayermini', 'potplayermini64', 'mpc-hc', 'mpc-hc64', 'mpc-be', 'mpc-be64',
  'mpv', 'kmplayer', 'kmplayer64x', 'wmplayer', 'video.ui', 'microsoft.media.player', 'spotify',
  'winword', 'excel', 'powerpnt', 'onenote', 'outlook', 'olk', 'wps', 'et', 'wpp',
  'notepad', 'notepad++', 'wordpad', 'code', 'obsidian', 'notion', 'typora',
  'acrord32', 'acrobat', 'foxitpdfreader', 'sumatrapdf', 'explorer',
  'line', 'discord', 'telegram', 'ms-teams',
])
const PLAY_GPU_MAX = 60   // GPU 負載超過這個（%）就當作在跑吃顯示卡的東西，不玩
// SHQueryUserNotificationState：1 螢幕鎖定或螢幕保護、3 全螢幕 Direct3D（遊戲）、4 簡報模式，這些時候不玩
const PLAY_BLOCK_STATES = [1, 3, 4]

let win = null
let guests = [] // 測試用：「呼叫所有生物」叫出來的其他動物，每隻一片自己的透明視窗（開發時才有）
let settingsWin = null
let tray = null
let metrics = null
let lastMetrics = null

// 負載歷史圖：每秒記一個點、留 5 分鐘，給設定視窗最上面的小折線圖用。
// 設定視窗關著也照記（一秒一個小物件，幾乎不花什麼），打開就看得到剛才的變化
const HISTORY_MS = 5 * 60 * 1000
const HISTORY_STEP_MS = 1000
const history = []

function recordHistory(state) {
  const t = Date.now()
  const last = history[history.length - 1]
  if (last && t - last.t < HISTORY_STEP_MS) return
  const gpu = state.gpu
  const point = {
    t,
    cpu: state.cpu.load,
    gpu: gpu.load,
    mem: state.mem.load,
    vram: gpu.vramTotal ? (gpu.vramUsed / gpu.vramTotal) * 100 : null,
    down: state.net.down,
    up: state.net.up,
  }
  history.push(point)
  while (history.length && t - history[0].t > HISTORY_MS) history.shift()
  sendToSettings('settings:history-point', point)
}
let config = { ...DEFAULTS }
let lastIconLoad = -1
let currentLoad = 0
let interactive = false
let menuOpen = false // 吉祥物身上的右鍵選單開著
let expanded = false // 拖曳中：視窗展開成涵蓋所有螢幕
let layout = null // 最後一次算出的視窗尺寸與工具列高度；renderer 太晚載入來不及收 layout 事件時主動來問
let promoteTimer = null
const trayIcons = new Map()
const birdIcons = []
const staticIcons = new Map()
const skinIcons = new Map() // 造型包角色 id → 系統匣圖示（用到才畫）
let pawIcon = null // 設定視窗的工作列圖示：兩個小腳掌（paw.js），跟 exe 圖示一樣
// 視窗圖示（工作列、Alt+Tab）在 100% / 150% / 200% 縮放下分別要 32 / 48 / 64px
const WINDOW_ICON_SCALES = [[1, 32], [1.5, 48], [2, 64]]
let birdFrame = 0
let birdTimer = null
const windowWatcher = new WindowWatcher()
const keyWatcher = new KeyWatcher()
let lastPerchesJson = ''
let adventure = null // 冒險模式（adventure.js），設定讀進來之後才建立
let skinEditor = null // 造型包編輯器（skin-editor.js），第一次打開才開視窗

const configPath = () => path.join(app.getPath('userData'), 'settings.json')

function migrateLegacySettings() {
  // 設定視窗自己記的東西（明亮／黑暗、上次開的分頁）存在 Local Storage，跟設定檔分開搬
  const storage = path.join(app.getPath('userData'), 'Local Storage')
  if (!fs.existsSync(storage)) {
    for (const dir of LEGACY_NAMES) {
      const legacy = path.join(app.getPath('appData'), dir, 'Local Storage')
      if (!fs.existsSync(legacy)) continue
      try { fs.cpSync(legacy, storage, { recursive: true }) } catch (_) { /* 搬不過來就從預設開始 */ }
      break
    }
  }
  if (fs.existsSync(configPath())) return
  for (const dir of LEGACY_NAMES) {
    const legacy = path.join(app.getPath('appData'), dir, 'settings.json')
    if (!fs.existsSync(legacy)) continue
    try {
      fs.mkdirSync(path.dirname(configPath()), { recursive: true })
      // 用複製不用搬移：舊版 exe 如果還在用，它的設定不會不見
      fs.copyFileSync(legacy, configPath())
    } catch (_) { /* 搬不過來就用預設值 */ }
    return
  }
}

function loadConfig() {
  migrateLegacySettings()
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'))
    config = { ...DEFAULTS, ...raw }
    // 舊版的活動範圍叫 flyMode（'bar' | 'free'），換成通用的開關
    if (raw.roamScreen === undefined && raw.flyMode !== undefined) config.roamScreen = raw.flyMode === 'free'
    delete config.flyMode
  } catch (_) {
    config = { ...DEFAULTS }
  }
  // 造型包的角色要等造型包讀進來才知道有沒有（見 loadSkins）
  if (!MASCOTS.includes(config.mascot) && !isPackMascot(config.mascot)) config.mascot = DEFAULTS.mascot
  config.hiddenMascots = Array.isArray(config.hiddenMascots) ? [...new Set(config.hiddenMascots.filter((id) => MASCOTS.includes(id)))] : []
  config.hiddenRegions = Array.isArray(config.hiddenRegions) ? [...new Set(config.hiddenRegions.filter((r) => D.BUILTIN_REGIONS.includes(r)))] : []
  if (!SETTING_RULES.disabledPacks(config.disabledPacks)) config.disabledPacks = []
  // 一隻都看不到、桌面上這隻被藏起來：等讀完造型包再處理（ensureVisibleMascot）
  const egg = config.salmonEgg
  if (!egg || typeof egg.hatchAt !== 'number' || egg.hatchAt <= Date.now()) config.salmonEgg = null // 關著的時候孵化了
}

/**
 * 先寫成 settings.json.tmp 再改名蓋過去（跟冒險存檔一樣）：寫到一半當機、斷電，原本的設定檔還是好的，
 * 不會整份變回預設值。改名遇到防毒、索引抓著檔案會等一下再試（skins.renameRetry）。
 */
function saveConfig() {
  const file = configPath()
  const tmp = `${file}.tmp`
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2))
    skins.renameRetry(tmp, file)
  } catch (_) { /* 設定存不起來不是致命問題 */ }
}

/** probe.ps1 在開發時在 src 裡，打包後被放到 resources 下。 */
function probeScriptPath() {
  const packed = path.join(process.resourcesPath || '', 'probe.ps1')
  if (process.resourcesPath && fs.existsSync(packed)) return packed
  return path.join(__dirname, 'probe.ps1')
}

/** 可以在整個畫面活動：視窗蓋滿整台螢幕，而不是只有底部一條。每種吉祥物都適用。 */
function freeRoam() {
  return !!config.roamScreen && (!isPackMascot(config.mascot) || packCanRoam(config.mascot)) // 造型包的角色要有爬牆的圖
}

function targetDisplay() {
  const displays = screen.getAllDisplays()
  if (config.displayId !== null) {
    const found = displays.find((d) => d.id === config.displayId)
    if (found) return found
  }
  return screen.getPrimaryDisplay()
}

function positionWindow() {
  if (!win || win.isDestroyed()) return
  const d = targetDisplay()
  const all = screen.getAllDisplays()
  let bounds
  if (expanded) {
    // 拖曳中：視窗涵蓋所有螢幕，才能拖到別台、也不限制往上抬多高
    const left = Math.min(...all.map((x) => x.bounds.x))
    const top = Math.min(...all.map((x) => x.bounds.y))
    const right = Math.max(...all.map((x) => x.bounds.x + x.bounds.width))
    const bottom = Math.max(...all.map((x) => x.bounds.y + x.bounds.height))
    // 四邊各內縮 1 像素：置頂視窗完整蓋住一整台螢幕時，Windows 會當成有全螢幕程式，
    // 把工具列收起來又放出來（看起來像工具列跳一下）
    bounds = { x: left + 1, y: top + 1, width: right - left - 2, height: bottom - top - 2 }
  } else if (freeRoam()) {
    // 整個螢幕：整台螢幕都是吉祥物的，平常一樣整片穿透，不會擋到任何東西
    bounds = { ...d.bounds }
  } else {
    // 用 bounds 而不是 workArea：我們要蓋在工具列上面，不是停在工具列上方。
    bounds = {
      x: d.bounds.x,
      y: d.bounds.y + d.bounds.height - BAR_HEIGHT,
      width: d.bounds.width,
      height: BAR_HEIGHT,
    }
  }
  win.setBounds(bounds)
  layout = layoutFor(bounds, expanded)
  win.webContents.send('layout', layout)
  positionGuests()
}

/**
 * 視窗範圍 → 給 renderer 的版面：每台螢幕的範圍與地面（座標換成視窗內座標）。地面 = 工作區底部，也就是工具列上緣；
 * 工具列在別邊或自動隱藏時工作區底部等於螢幕底部，吉祥物就直接站在螢幕底部。
 */
function layoutFor(bounds, isExpanded) {
  return {
    width: bounds.width,
    height: bounds.height,
    originX: bounds.x,
    originY: bounds.y,
    expanded: isExpanded,
    free: freeRoam(),
    homeId: targetDisplay().id,
    displays: screen.getAllDisplays().map((x) => ({
      id: x.id,
      left: x.bounds.x - bounds.x,
      right: x.bounds.x + x.bounds.width - bounds.x,
      top: x.bounds.y - bounds.y,
      bottom: x.bounds.y + x.bounds.height - bounds.y,
      ground: x.workArea.y + x.workArea.height - bounds.y,
    })),
  }
}

// ---------------------------------------------------------------- 測試用：呼叫所有生物

/**
 * 設定視窗的測試按鈕（開發時才有）：把其他種動物也叫出來，每隻一片跟吉祥物一樣的透明視窗，
 * 跑的是同一份 renderer（網址帶 ?guest=動物），所以彩蛋、打字拍鍵盤都是真的動作，可以一次看全部。
 * 牠們不接滑鼠（一直穿透），彩蛋測試按鈕和按鍵會一起送給牠們。再按一次收回。
 */
function toggleGuests() {
  if (guests.length) {
    closeGuests()
    return
  }
  const others = visibleMascots().filter((id) => id !== config.mascot && !(id === 'salmon' && config.salmonEgg))
  others.forEach((id, i) => {
    const g = new BrowserWindow({
      width: 800,
      height: BAR_HEIGHT,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    g.setAlwaysOnTop(true, 'screen-saver')
    g.setIgnoreMouseEvents(true)
    g.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), {
      // slot 決定一開始站在工具列的哪裡，大家平均分開，不會全部疊在中間
      query: { guest: id, slot: String(i + 1), slots: String(others.length + 1) },
    })
    g.once('ready-to-show', () => {
      if (g.isDestroyed()) return
      g.webContents.send('config', config)
      positionGuests()
      g.showInactive()
    })
    g.on('closed', () => { guests = guests.filter((x) => x !== g) })
    guests.push(g)
  })
}

function closeGuests() {
  for (const g of guests) if (!g.isDestroyed()) g.destroy()
  guests = []
}

/** 客人的視窗跟吉祥物一樣大、一樣位置；吉祥物被拖曳時視窗會展開，客人不用跟著展開。 */
function positionGuests() {
  if (!guests.length || !win || win.isDestroyed()) return
  const d = targetDisplay()
  const bounds = freeRoam()
    ? { ...d.bounds }
    : { x: d.bounds.x, y: d.bounds.y + d.bounds.height - BAR_HEIGHT, width: d.bounds.width, height: BAR_HEIGHT }
  const l = layoutFor(bounds, false)
  for (const g of guests) {
    if (g.isDestroyed()) continue
    g.setBounds(bounds)
    g.webContents.send('layout', l)
  }
}

/** 送給吉祥物的東西也送給客人一份。 */
function sendToGuests(channel, data) {
  for (const g of guests) if (!g.isDestroyed()) g.webContents.send(channel, data)
}

function createWindow() {
  win = new BrowserWindow({
    width: 800,
    height: BAR_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,     // 不搶焦點，點到也不會讓目前的視窗失焦
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // 否則被遮住時動畫會停
    },
  })

  win.setAlwaysOnTop(true, 'screen-saver') // 這個層級才會蓋在 Windows 工具列上
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setIgnoreMouseEvents(true) // 預設整片穿透，工具列照常可用；游標靠近吉祥物才轉送滑鼠移動（見 applyPassThrough）

  // 畫面是透明且點不到的，出問題時看起來就只是「什麼都沒有」，
  // 所以把 renderer 的錯誤轉印到終端機，不然很難查。
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 2) console.error(`[renderer] ${source}:${line} ${message}`)
  })
  win.webContents.on('preload-error', (_e, file, err) => {
    console.error(`[preload] ${file}`, err)
  })
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error(`[load failed] ${code} ${desc}`)
  })

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))

  win.once('ready-to-show', () => {
    win.webContents.send('config', config)
    applyCrabVisibility()
    prepareTrayIcons()
      .then(() => applyTrayMascot())
      .catch((err) => console.error('[tray] 畫系統匣圖示失敗，繼續使用備用圖示：', err))
  })
}

// ---------------------------------------------------------------- 其他視窗（小鳥停的標題列、螃蟹爬的外框）

/** 只有在整個螢幕模式、而且開了「到其他視窗上」時才需要盯著其他視窗（水生動物不會到其他視窗上）。 */
function applyWindowWatcher() {
  const want = freeRoam() && config.perchWindows && config.showCrab && goesOnWindows(config.mascot)
  if (want && win && !win.isDestroyed()) {
    // 告訴偵測程序吉祥物視窗是哪一個，只排除它（設定視窗要照實際的前後順序算進去）
    const h = win.getNativeWindowHandle()
    windowWatcher.excludeHwnd = (h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0))).toString()
  }
  if (want) windowWatcher.start()
  else windowWatcher.stop()
}

/** [a, b] 區間扣掉 [c, d]。 */
function subtractRange(segs, c, d) {
  const out = []
  for (const [a, b] of segs) {
    if (d <= a || c >= b) {
      out.push([a, b])
      continue
    }
    if (c > a) out.push([a, c])
    if (d < b) out.push([d, b])
  }
  return out
}

/**
 * 視窗清單（實體像素、最上層的在前）→ 換成螢幕 DIP 座標的外框（螃蟹沿著爬），
 * 以及可以站的上緣線段（小鳥降落、螃蟹跳下去落腳）。
 * 上緣被上層視窗蓋住的那一段扣掉，不然會看起來停在別的視窗中間。
 */
function computeWindowShapes(list) {
  const rects = list.map((w) => {
    const phys = { x: w.l, y: w.t, width: w.r - w.l, height: w.b - w.t }
    let r = phys
    try { r = screen.screenToDipRect(null, phys) } catch (_) { /* 換不了就當作 100% 縮放 */ }
    return { id: w.id, x: r.x, y: r.y, w: r.width, h: r.height }
  })
  const perches = []
  rects.forEach((w, i) => {
    let segs = [[w.x, w.x + w.w]]
    for (let j = 0; j < i && segs.length; j++) {
      const o = rects[j]
      if (o.y > w.y + 1 || o.y + o.h < w.y) continue
      segs = subtractRange(segs, o.x, o.x + o.w)
    }
    for (const [x1, x2] of segs) {
      if (x2 - x1 >= 60) {
        perches.push({ id: w.id, wx: Math.round(w.x), y: Math.round(w.y), x1: Math.round(x1), x2: Math.round(x2) })
      }
    }
  })
  const windows = rects.map((w) => ({ id: w.id, x: Math.round(w.x), y: Math.round(w.y), w: Math.round(w.w), h: Math.round(w.h) }))
  return { perches, windows }
}

/**
 * 桌面上有吉祥物時：開著「打字時拍鍵盤」才讀鍵盤（只數次數），開著「跟滑鼠玩」才看前景程式（見 key-watcher.js）。
 * 冒險模式開著也要兩個都讀：打字、玩遊戲時經驗漲比較快（一樣只數次數，不記錄按了什麼）。
 */
function applyKeyWatcher() {
  keyWatcher.configure({
    keys: !!((config.typingFx && config.showCrab) || config.rpgEnabled),
    focus: !!((config.mousePlay && config.showCrab) || config.rpgEnabled),
  })
  sendLeisure()
}

keyWatcher.on('keys', (keys) => {
  if (adventure) adventure.onKeys(keys)
  // 拍鍵盤關著的話吉祥物不用知道（鍵盤是為了冒險模式才讀的）
  if (!config.typingFx || !config.showCrab) return
  if (win && !win.isDestroyed()) win.webContents.send('keys', keys)
  sendToGuests('keys', keys)
})

let focusApp = { state: 0, app: '' } // 前景是哪個程式、有沒有全螢幕遊戲（key-watcher 每秒看一次，變了才通知）
keyWatcher.on('focus', (f) => {
  focusApp = f
  sendLeisure()
})

/** 現在是不是休閒時間（可以跟滑鼠玩）：前景是清單裡的休閒程式、沒有全螢幕遊戲、GPU 負載不高。 */
function leisureNow() {
  if (!config.mousePlay || !config.showCrab) return false
  if (!LEISURE_APPS.has(focusApp.app) || PLAY_BLOCK_STATES.includes(focusApp.state)) return false
  const gpu = lastMetrics && lastMetrics.gpu ? lastMetrics.gpu.load : null
  return !(gpu > PLAY_GPU_MAX) // 讀不到 GPU（N/A）就只看前景程式
}

function sendLeisure() {
  const v = leisureNow()
  if (win && !win.isDestroyed()) win.webContents.send('leisure', v)
  sendToGuests('leisure', v)
}

// ---------------------------------------------------------------- 冒險模式

/** 給冒險模式判斷使用者在做什麼：前景程式、全螢幕狀態、是不是休閒程式、GPU 負載。 */
function rpgFocus() {
  const gpu = lastMetrics && lastMetrics.gpu ? lastMetrics.gpu.load : null
  return { state: focusApp.state, app: focusApp.app, leisure: LEISURE_APPS.has(focusApp.app), gpu: gpu === null ? 0 : gpu }
}

/** 冒險裡發生的事請吉祥物冒提示；前景是全螢幕遊戲、簡報的時候不冒。 */
function sendRpgFx(fx) {
  if (!win || win.isDestroyed() || !config.showCrab) return
  if (focusApp.state === 3 || focusApp.state === 4) return
  win.webContents.send('rpg-fx', fx)
}

// ---------------------------------------------------------------- 造型包

// 這次啟動載入的造型包（啟用、檢查通過的）；裝新的、刪掉、啟用停用都要重新啟動才生效
let skinState = { list: [], packs: [] }
let skinsChanged = false

/** 啟動時讀造型包，把內容加進冒險模式的清單（要在冒險模式讀存檔之前）。 */
function loadSkins() {
  try {
    skinState = skins.loadPacks(app.getPath('userData'), config.disabledPacks)
    for (const p of skinState.packs) D.addPack(p)
  } catch (err) {
    console.error('[skins] 讀造型包失敗：', err)
    skinState = { list: [], packs: [] }
  }
  // 桌面上是造型包的角色、但這次沒載入（停用、刪掉、壞掉）或被藏起來：換成看得到的第一隻；一隻都沒有就讓螃蟹回來
  ensureVisibleMascot()
}

/** 設定視窗列表用：重新看一次資料夾（剛匯入、刪掉的也看得到），但不會改這次已經載入的內容。 */
function skinList() {
  try {
    return skins.loadPacks(app.getPath('userData'), config.disabledPacks).list.map((x) => ({
      ...x,
      loaded: skinState.packs.some((p) => p.id === x.id),
    }))
  } catch (_) {
    return []
  }
}

/**
 * 匯入造型包：.pawpack／.zip 檔、資料夾裡的 pack.json 或整個資料夾 → 檢查 → 複製進來。
 * p 沒給就跳出選檔案的視窗（Windows 的選檔案視窗不能選資料夾，所以資料夾是選裡面的 pack.json）。
 */
async function importSkin(p, parent) {
  if (!p) {
    const res = await dialog.showOpenDialog(parent, {
      title: '選造型包（.pawpack、.zip，或造型包資料夾裡的 pack.json）',
      properties: ['openFile'],
      filters: [{ name: '爪印造型包', extensions: ['pawpack', 'zip', 'json'] }],
    })
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
    p = res.filePaths[0]
  }
  const r = skins.importPackPath(p, app.getPath('userData'))
  if (r.ok) {
    skinsChanged = true
    // 之前停用過同一個 id 的話，重新匯入就當作要用
    if (config.disabledPacks.includes(r.id)) update({ disabledPacks: config.disabledPacks.filter((x) => x !== r.id) })
  }
  return r
}

/**
 * 重新啟動（換了繪圖方式、造型包改過才會生效）。
 * portable exe 要重開使用者點的那個 exe，不能重開暫存資料夾裡那份（結束時會被清掉）。
 */
function relaunch() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE
  app.relaunch(portable ? { execPath: portable, args: [] } : undefined)
  app.quit()
}

/**
 * 範例造型包（examples/skins/example，npm run example-pack 產生）：打包後在 resources\example-skin
 * （extraResources，在 asar 外面，跟 probe.ps1 一樣），開發時直接用專案裡的。
 */
function exampleSkinDir() {
  const packed = path.join(process.resourcesPath || '', 'example-skin')
  if (process.resourcesPath && fs.existsSync(path.join(packed, 'pack.json'))) return packed
  return path.join(app.getAppPath(), 'examples', 'skins', 'example')
}

/** 把範例造型包裝進來；已經裝了的話先問（重新裝會換回原本的樣子，改過的會不見）。 */
async function installExampleSkin(parent) {
  const dir = exampleSkinDir()
  if (!fs.existsSync(path.join(dir, 'pack.json'))) return { ok: false, errors: ['找不到範例造型包'] }
  if (skinList().some((x) => x.id === 'example')) {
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
  return importSkin(dir, parent)
}

/** 把範例造型包複製到選的地方，打開來看 pack.json 和圖怎麼寫。 */
async function exportExampleSkin(parent) {
  const src = exampleSkinDir()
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
async function removeSkin(id, parent) {
  const item = skinList().find((x) => x.id === id)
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
  const ok = skins.removePack(id, app.getPath('userData'))
  if (ok) {
    skinsChanged = true
    if (config.disabledPacks.includes(id)) update({ disabledPacks: config.disabledPacks.filter((x) => x !== id) })
  }
  return { ok }
}

function initAdventure() {
  adventure = createAdventure({
    userData: () => app.getPath('userData'),
    focus: rpgFocus,
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    sendFx: sendRpgFx,
    dev: () => !app.isPackaged,
    appLabel: APP_LABEL,
    windowIcon: () => pawIcon || mascotIcon(),
    titlebarColors: TITLEBAR_COLORS,
    titlebarHeight: TITLEBAR_HEIGHT,
    initialTheme: () => settingsTheme,
    packs: () => skinState.packs,
    sheet: (packId, sheetId) => skins.sheetDataUrl(app.getPath('userData'), skinState.packs, packId, sheetId),
    background: (packId, file) => skins.backgroundDataUrl(app.getPath('userData'), skinState.packs, packId, file),
    // 冒險視窗的夥伴列表點一下：換桌面上的吉祥物（跟設定視窗選角色一樣，彩蛋、藏起來的規則都照舊）
    setMascot: (id) => {
      if (id === config.mascot) return { ok: true }
      if (id === 'salmon' && config.salmonEgg) return { ok: false, reason: '櫻花鉤吻鮭的魚卵還在孵化，等一下才能換' }
      return applySettings({ mascot: id }) ? { ok: true } : { ok: false, reason: '這隻現在不能換上桌面' }
    },
  })
  adventure.load()
  adventure.setHidden(hiddenSets())
  adventure.setMascot(config.mascot)
  if (config.rpgEnabled) adventure.start()
}

function openAdventure() {
  if (adventure) adventure.openWindow()
}

windowWatcher.on('windows', (list) => {
  const shapes = computeWindowShapes(list)
  const json = JSON.stringify(shapes)
  if (json === lastPerchesJson) return
  lastPerchesJson = json
  if (win && !win.isDestroyed()) win.webContents.send('perches', shapes)
  sendToGuests('perches', shapes)
})

// ---------------------------------------------------------------- 系統匣圖示

/**
 * 系統匣圖示跟工具列上的螃蟹用同一份 crab.js 畫法：趁螃蟹視窗載入好，
 * 一次把 21 種顏色 × 3 種解析度畫好快取起來。視窗隱藏時一樣能畫。
 * 還沒畫好、或畫失敗時，trayImage() 會退回 tray-icon.js 的點陣版本，
 * 確保系統匣入口無論如何都存在。
 */
async function prepareTrayIcons() {
  const sizes = TRAY_SCALES.map(([, px]) => px)
  const script = `(() => {
    const crab = {}
    for (const b of ${JSON.stringify(TRAY_BUCKETS)}) {
      const hue = window.CrabArt.loadToHue(b)
      crab[b] = ${JSON.stringify(sizes)}.map((px) => window.CrabArt.renderIcon(px, hue))
    }
    const bird = []
    for (let i = 0; i < ${BIRD_FRAMES}; i++) {
      bird.push(${JSON.stringify(sizes)}.map((px) => window.BirdArt.renderIcon(px, i / ${BIRD_FRAMES})))
    }
    const statics = {}
    for (const id of ${JSON.stringify(STATIC_TRAY_MASCOTS)}) {
      const art = (window.MascotArt || {})[id]
      if (art) statics[id] = ${JSON.stringify(sizes)}.map((px) => art.renderIcon(px))
    }
    const paw = window.PawArt ? ${JSON.stringify(WINDOW_ICON_SCALES.map(([, px]) => px))}.map((px) => window.PawArt.renderIcon(px)) : null
    return { crab, bird, statics, paw }
  })()`
  const { crab, bird, statics, paw } = await withTimeout(win.webContents.executeJavaScript(script), 5000)
  for (const b of TRAY_BUCKETS) trayIcons.set(b, toImage(crab[b]))
  birdIcons.length = 0
  bird.forEach((urls) => birdIcons.push(toImage(urls)))
  for (const [id, urls] of Object.entries(statics)) staticIcons.set(id, toImage(urls))
  if (paw) {
    pawIcon = nativeImage.createEmpty()
    WINDOW_ICON_SCALES.forEach(([scaleFactor], i) => pawIcon.addRepresentation({ scaleFactor, dataURL: paw[i] }))
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.setIcon(pawIcon) // 圖示畫好之前就打開的設定視窗
  }
}

/** 系統匣三種解析度的 data URL 合成一張圖示。 */
function toImage(urls) {
  const img = nativeImage.createEmpty()
  TRAY_SCALES.forEach(([scaleFactor], i) => img.addRepresentation({ scaleFactor, dataURL: urls[i] }))
  return img
}

/**
 * 造型包角色的系統匣圖示：跟冒險視窗夥伴列表同一張（SkinArt.icon，站著那個動作的第一格），在吉祥物視窗畫，
 * 再切掉透明的邊放到剛好。sheet 還沒載入時 icon 會回傳空字串，等一下再試；畫不出來就繼續用螃蟹。
 */
async function prepareSkinTrayIcon(id) {
  const c = packChar(id)
  if (!c || !c.anims.idle || skinIcons.has(id) || !win || win.isDestroyed()) return
  const pack = id.split(':')[0]
  const { sheet, frames } = c.anims.idle
  const script = `(async () => {
    for (let i = 0; i < 50; i++) {
      const art = window.SkinArt
      const big = art && art.sheetDef(${JSON.stringify(pack)}, ${JSON.stringify(sheet)}) && art.icon(${JSON.stringify(pack)}, ${JSON.stringify(sheet)}, ${JSON.stringify(frames[0])}, 256)
      if (big) {
        // 畫格四周的空白切掉再縮，16 px 才看得清楚
        const img = new Image()
        img.src = big
        await img.decode()
        const cv = document.createElement('canvas')
        cv.width = cv.height = 256
        const c = cv.getContext('2d')
        c.drawImage(img, 0, 0)
        const d = c.getImageData(0, 0, 256, 256).data
        let x0 = 256, y0 = 256, x1 = -1, y1 = -1
        for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
          if (d[(y * 256 + x) * 4 + 3] > 16) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
        }
        if (x1 < 0) return null
        const w = x1 - x0 + 1
        const h = y1 - y0 + 1
        return ${JSON.stringify(TRAY_SCALES.map(([, px]) => px))}.map((px) => {
          const out = document.createElement('canvas')
          out.width = out.height = px
          const k = px / Math.max(w, h)
          const o = out.getContext('2d')
          o.imageSmoothingQuality = 'high'
          o.drawImage(cv, x0, y0, w, h, (px - w * k) / 2, (px - h * k) / 2, w * k, h * k)
          return out.toDataURL()
        })
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    return null
  })()`
  const urls = await withTimeout(win.webContents.executeJavaScript(script), 8000)
  if (urls) skinIcons.set(id, toImage(urls))
}

/** 這隻吉祥物用固定圖示的話回傳那張圖示（還沒畫好就是 null，先用螃蟹的頂著）。 */
function staticTrayIcon() {
  if (isPackMascot(config.mascot)) return skinIcons.get(config.mascot) || null
  return STATIC_TRAY_MASCOTS.includes(config.mascot) ? staticIcons.get(config.mascot) || null : null
}

/** 設定視窗等地方要用的「目前吉祥物」圖示。 */
function mascotIcon() {
  if (config.mascot === 'bird' && birdIcons.length) return birdIcons[0]
  return staticTrayIcon() || trayImage(0)
}

function bucketOf(load) {
  return Math.round(Math.max(0, Math.min(100, load || 0)) / 5) * 5
}

function trayImage(bucket) {
  return trayIcons.get(bucket) || createCrabIcon(bucket)
}

function refreshTrayIcon(load) {
  if (!tray || config.mascot !== 'crab') return // 只有螃蟹跟著負載變色；小鳥用計時器換張，其他動物是固定的一張
  const bucket = bucketOf(load)
  if (bucket === lastIconLoad) return
  lastIconLoad = bucket
  tray.setImage(trayImage(bucket))
}

/** 小鳥搖頭：一張接一張換，負載越高換得越快。 */
function tickBirdIcon() {
  clearTimeout(birdTimer)
  birdTimer = null
  if (!tray || config.mascot !== 'bird') return
  if (birdIcons.length) {
    birdFrame = (birdFrame + 1) % birdIcons.length
    tray.setImage(birdIcons[birdFrame])
  }
  const t = Math.max(0, Math.min(1, currentLoad / 100))
  const [slow, fast] = BIRD_CYCLES_PER_SEC
  const cyclesPerSec = slow + (fast - slow) * t
  birdTimer = setTimeout(tickBirdIcon, Math.round(1000 / (cyclesPerSec * BIRD_FRAMES)))
}

/** 換吉祥物、或系統匣重新建立後，讓圖示回到對的樣子。 */
function applyTrayMascot() {
  clearTimeout(birdTimer)
  birdTimer = null
  if (!tray) return
  if (config.mascot === 'bird') {
    tickBirdIcon()
  } else if (staticTrayIcon()) {
    tray.setImage(staticTrayIcon())
  } else if (isPackMascot(config.mascot)) {
    // 造型包角色：第一次用到才畫（原本的圖示畫好之後吉祥物視窗才確定載入好了），畫好再換上去
    tray.setImage(trayImage(bucketOf(currentLoad)))
    if (!trayIcons.size) return
    const id = config.mascot
    prepareSkinTrayIcon(id)
      .then(() => { if (config.mascot === id && skinIcons.has(id)) applyTrayMascot() })
      .catch((err) => console.error('[tray] 畫造型包角色的系統匣圖示失敗，繼續使用螃蟹：', err))
  } else {
    lastIconLoad = -1
    refreshTrayIcon(currentLoad)
  }
}

function createTray() {
  lastIconLoad = -1
  lastTrayTip = null
  tray = new Tray(trayImage(bucketOf(currentLoad)))
  tray.setToolTip(APP_LABEL)
  tray.setContextMenu(buildMenu())
  tray.on('click', openSettings) // 左鍵直接開設定，右鍵才是選單
  applyTrayMascot()

  clearTimeout(promoteTimer)
  promoteTimer = setTimeout(() => syncTrayPromotion(0, false), PROMOTE_RETRY_MS[0])
}

function destroyTray() {
  clearTimeout(promoteTimer)
  clearTimeout(birdTimer)
  birdTimer = null
  if (tray) tray.destroy()
  tray = null
}

// ---------------------------------------------------------------- 右下角直接顯示 / 收進 ^

/**
 * Windows 11 預設把新程式的系統匣圖示收進 ^ 箭頭裡，要使用者自己到
 * 「設定 → 個人化 → 工作列 → 其他系統匣圖示」打開。那個開關其實就是
 * HKCU\Control Panel\NotifyIconSettings\<id> 底下的 IsPromoted（1 直接顯示、0 收進 ^），
 * 每筆紀錄用 ExecutablePath 對應到 exe。
 *
 * 系統匣圖示一直都在，設定裡的「在右下角顯示小圖示」決定 IsPromoted：
 * 每個 exe 位置第一次啟動時照設定改一次，之後使用者若在 Windows 設定裡自己改了，就尊重他的選擇；
 * 只有在設定視窗切換這個選項時才會再改。Windows 10 用的是另一種二進位格式，找不到紀錄就放棄。
 *
 * exe 路徑和要改成的值用環境變數傳進去，使用者名稱是中文的電腦也不會有編碼問題。
 */
const PROMOTE_TRAY_PS = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$exe = $env:PAWFORMANCE_EXE',
  '$want = [int]$env:PAWFORMANCE_PROMOTE',
  "$result = 'notfound'",
  "foreach ($key in Get-ChildItem 'HKCU:\\Control Panel\\NotifyIconSettings') {",
  '  $p = Get-ItemProperty $key.PSPath',
  '  if ($p.ExecutablePath -and $p.ExecutablePath -eq $exe) {',
  "    if ([int]$p.IsPromoted -eq $want) { if ($result -eq 'notfound') { $result = 'already' } }",
  "    else { Set-ItemProperty $key.PSPath -Name IsPromoted -Value $want -Type DWord; $result = 'changed' }",
  '  }',
  '}',
  '$result',
].join('\n')

/**
 * 轉成長檔名。portable exe 解壓到 %TEMP% 執行，使用者資料夾名稱有空白之類的時候，
 * process.execPath 會是 8.3 短檔名（C:\Users\WINDOW~1\...），但 Windows 的系統匣紀錄存的是長檔名，
 * 直接比對會永遠找不到。
 */
function longPath(p) {
  try {
    return fs.realpathSync.native(p)
  } catch (_) {
    return p
  }
}

/**
 * 照「在右下角顯示小圖示」改 Windows 的紀錄。force 是設定視窗剛切換過（一定要改）；
 * 不是的話（啟動時）這個 exe 位置已經改過一次就不再動，尊重使用者在 Windows 設定裡的選擇。
 * promotedTrayPaths 記的是「已經照設定改過一次」的 exe 位置（名稱沿用舊版）。
 */
function syncTrayPromotion(attempt, force) {
  if (process.platform !== 'win32' || !tray) return
  const exe = longPath(process.execPath)
  const known = (config.promotedTrayPaths || []).some((p) => p.toLowerCase() === exe.toLowerCase())
  if (known && !force) return

  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PROMOTE_TRAY_PS, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 15000, env: { ...process.env, PAWFORMANCE_EXE: exe, PAWFORMANCE_PROMOTE: config.showTray ? '1' : '0' } },
    (_err, stdout) => {
      const result = String(stdout || '').trim()
      if (result === 'changed' || result === 'already') {
        if (!known) update({ promotedTrayPaths: [...(config.promotedTrayPaths || []), exe] })
        // 剛改好的話重新掛一次圖示，Explorer 重新登記時就會照新設定顯示或收進 ^
        if (result === 'changed' && tray) {
          destroyTray()
          createTray()
        }
      } else if (attempt + 1 < PROMOTE_RETRY_MS.length) {
        promoteTimer = setTimeout(() => syncTrayPromotion(attempt + 1, force), PROMOTE_RETRY_MS[attempt + 1])
      }
    }
  )
}

// ---------------------------------------------------------------- 開機自動啟動

/**
 * 開機時要執行的程式。
 *
 * 之前直接用 process.execPath，但 portable exe 執行時其實是先解壓到暫存資料夾、
 * 再從那裡跑，所以 execPath 是暫存資料夾裡的那份；登出後暫存檔被清掉，
 * 開機時登錄檔指向的檔案已經不在了，看起來就是「沒有自動啟動」。
 * electron-builder 會把使用者實際點的那個 exe 放在 PORTABLE_EXECUTABLE_FILE。
 *
 * 開發時（npm start）execPath 是 electron.exe，要把專案路徑當參數。
 *
 * 另外 Electron 寫進登錄檔時不會幫路徑加引號。路徑裡有空白（例如使用者名稱是
 * 「windows user」）的話，Windows 開機時會在空白處切斷、去找 C:\Users\windows，
 * 一樣什麼都不會啟動，所以 exe 路徑和參數都要自己加引號。
 */
function loginItemOptions() {
  const quote = (s) => (/^".*"$/.test(s) ? s : `"${s}"`)
  const portable = process.env.PORTABLE_EXECUTABLE_FILE
  if (portable) return { path: quote(portable), args: [] }
  if (!app.isPackaged) return { path: quote(process.execPath), args: [quote(app.getAppPath())] }
  return { path: quote(process.execPath), args: [] }
}

/** 啟動時也套用一次：exe 被搬到別的地方後，登錄檔裡的路徑會跟著更新。 */
function applyLoginItem() {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return
  try {
    // 舊版用預設名稱寫入、路徑又是暫存資料夾，先清掉，免得留下一筆壞掉的紀錄
    if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: false })
    // 改名前的開機啟動項目（例如 Monitor-CPU）也清掉，不然開機時舊版 exe 會跟新版一起跑
    if (process.platform === 'win32') for (const name of LEGACY_NAMES) app.setLoginItemSettings({ openAtLogin: false, name })
    app.setLoginItemSettings({ openAtLogin: !!config.startOnLogin, name: APP_NAME, ...loginItemOptions() })
  } catch (err) {
    console.error('[login item] 設定開機自動啟動失敗：', err)
  }
}

// ---------------------------------------------------------------- 顯示開關

/**
 * 重新接好滑鼠。穿透中的視窗靠 Electron 的全域滑鼠鉤子知道游標移上來，但鉤子只要有一次太久沒回應
 * （例如剛從睡眠恢復、整台電腦都很忙），Windows 就會默默把它拿掉，之後怎麼點都沒反應，要重開程式才好。
 * 先關掉轉送再打開，Electron 會重新裝一次鉤子；順便把視窗重新頂到最上層（恢復時工具列之類的可能蓋上來），
 * 接管狀態也重設成穿透。
 */
let lastMouseRefresh = 0
function refreshMouse() {
  if (!win || win.isDestroyed()) return
  lastMouseRefresh = Date.now()
  interactive = false
  win.setIgnoreMouseEvents(true)
  if (forwarding) win.setIgnoreMouseEvents(true, { forward: true })
  if (win.isVisible()) {
    win.setAlwaysOnTop(false)
    win.setAlwaysOnTop(true, 'screen-saver')
  }
  win.webContents.send('mouse-reset')
}

function setInteractive(next) {
  if (!win || win.isDestroyed() || next === interactive) return
  interactive = next
  applyPassThrough()
}

/**
 * 穿透的時候要不要把滑鼠移動轉送給吉祥物視窗（forward）。
 * Windows 上轉送中的透明視窗每收到一次移動就會把游標設回箭頭，底下的程式又設回手指，
 * 結果游標在其他程式的按鈕上一直箭頭、手指來回閃，停下來才固定。所以只在游標靠近吉祥物
 * （吉祥物視窗回報的 hotZone）時才轉送，其他地方完全不轉送，游標交給底下的程式。
 * 游標在不在附近由 startCursorPoll 定期讀游標位置判斷。
 */
let forwarding = false
let hotZone = null // 吉祥物附近的範圍（螢幕座標）{ x1, y1, x2, y2 }，吉祥物視窗定期回報
function applyPassThrough() {
  if (!win || win.isDestroyed()) return
  if (interactive) win.setIgnoreMouseEvents(false)
  else win.setIgnoreMouseEvents(true, forwarding ? { forward: true } : undefined)
}

function updateForwarding(p) {
  const near = !!hotZone && p.x >= hotZone.x1 && p.x <= hotZone.x2 && p.y >= hotZone.y1 && p.y <= hotZone.y2
  if (near === forwarding) return
  forwarding = near
  if (!interactive) applyPassThrough()
}

/**
 * 穿透中的視窗靠 Electron 的全域滑鼠鉤子才知道游標移上來。但前景是系統管理員權限的視窗
 * （例如工作管理員、有些遊戲）時，Windows 不讓一般權限程式的鉤子收到滑鼠移動，
 * 吉祥物就不會接管滑鼠、也不會顯示數值。讀游標位置不受這個限制，所以另外定期讀，
 * 游標在視窗範圍內而且有移動就轉給 renderer，由它判斷是不是在吉祥物身上；離開視窗範圍時送一次 null。
 * 接管滑鼠之後也要繼續讀：那種情況下視窗本身一樣收不到滑鼠移動，不讀的話 renderer 會以為
 * 游標一直停在剛移上來的地方，數值要等吉祥物自己走開才會消失。
 * 右鍵選單開著時不讀：游標離開吉祥物會讓視窗恢復穿透，點選單外面就穿過去了，選單收不到、關不掉。
 */
function startCursorPoll() {
  let last = ''
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible() || menuOpen) {
      last = ''
      return
    }
    const p = screen.getCursorScreenPoint()
    sendPointer(p)
    updateForwarding(p)
    const b = win.getContentBounds()
    const x = p.x - b.x
    const y = p.y - b.y
    if (x < 0 || y < 0 || x >= b.width || y >= b.height) {
      if (last !== 'out') win.webContents.send('cursor', null)
      last = 'out'
      return
    }
    const key = `${x},${y}`
    if (key === last) return // 游標沒動就跟鉤子一樣不送，避免一直喚醒 renderer
    last = key
    win.webContents.send('cursor', { x, y })
  }, CURSOR_POLL_MS)
}

/**
 * 「跟滑鼠玩」要追的游標位置（螢幕座標），游標有動才送；也送給測試用的其他動物。
 * 只在休閒的時候送；開發時一直送，設定視窗的測試按鈕才有游標可以追。只讀位置，不會動到游標。
 */
let lastPointer = ''
function sendPointer(p) {
  if (!config.mousePlay || !(leisureNow() || !app.isPackaged)) return
  const key = `${p.x},${p.y}`
  if (key === lastPointer) return
  lastPointer = key
  win.webContents.send('pointer', { x: p.x, y: p.y })
  sendToGuests('pointer', { x: p.x, y: p.y })
}

function applyCrabVisibility() {
  if (!win || win.isDestroyed()) return
  if (config.showCrab) {
    positionWindow()
    win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
  } else {
    // 常見情境是在螃蟹身上按右鍵把自己關掉，這時滑鼠正好壓在牠身上、視窗處於
    // 接管狀態。不先恢復穿透的話，下次顯示時整片視窗會擋住工具列。
    setInteractive(false)
    expanded = false
    win.hide()
  }
  applyWindowWatcher()
  applyKeyWatcher()
}

/** 設定視窗切換「在右下角顯示小圖示」：照新的設定改 Windows 的紀錄（直接顯示 / 收進 ^）。 */
function applyTrayVisibility() {
  if (!tray) createTray()
  syncTrayPromotion(0, true)
}

const SALMON_HATCH_MS = 10 * 60 * 1000 // 魚卵多久孵化
let hatchTimer = null

/** 魚卵到時間就孵化（清掉 salmonEgg），吉祥物視窗會播孵化的動畫、設定視窗的鮭魚又可以選。 */
function scheduleSalmonHatch() {
  clearTimeout(hatchTimer)
  hatchTimer = null
  if (!config.salmonEgg) return
  hatchTimer = setTimeout(() => {
    hatchTimer = null
    if (config.salmonEgg && config.salmonEgg.hatchAt <= Date.now() + 50) update({ salmonEgg: null })
    else scheduleSalmonHatch() // 電腦睡眠之類的讓計時器提早或延後了，重新算
  }, Math.max(0, config.salmonEgg.hatchAt - Date.now()))
}

/**
 * 所有設定變更都從這裡進來（設定視窗、再開一次 exe）。
 * 系統匣圖示一直都在（「在右下角顯示小圖示」關掉只是收進 ^ 裡），所以吉祥物和小圖示可以都關掉；
 * 不合法的變更回傳 false，設定視窗會把畫面還原。
 */
function applySettings(patch, { auto = false } = {}) {
  const clean = {}
  for (const [key, value] of Object.entries(patch || {})) {
    if (SETTING_RULES[key] && SETTING_RULES[key](value)) clean[key] = value
  }
  if (!Object.keys(clean).length) return false
  // 關掉角色、地圖：至少要留一隻看得到的
  if (('hiddenMascots' in clean || 'hiddenRegions' in clean) && !visibleMascots({ ...config, ...clean }).length) return false

  // 彩蛋：正在用鮭魚的時候換成黑熊 → 黑熊把鮭魚吃掉，鮭魚留下一顆魚卵，孵化前不能再選鮭魚
  // （因為藏起來而自動換角色的時候不算）
  if (!auto && clean.mascot === 'bear' && config.mascot === 'salmon') {
    clean.salmonEgg = { hatchAt: Date.now() + SALMON_HATCH_MS, x: null }
  }
  update(clean)
  if ('salmonEgg' in clean) scheduleSalmonHatch()
  if ('showCrab' in clean) applyCrabVisibility()
  if ('showTray' in clean) applyTrayVisibility()
  if (('displayId' in clean || 'mascot' in clean || 'roamScreen' in clean) && config.showCrab) {
    expanded = false
    positionWindow()
  }
  if ('mascot' in clean || 'roamScreen' in clean || 'perchWindows' in clean) applyWindowWatcher()
  if ('mascot' in clean && guests.length) {
    // 叫出所有生物時換了吉祥物：重新叫一次，客人才不會跟吉祥物重複
    closeGuests()
    toggleGuests()
  }
  if ('showCrab' in clean && !config.showCrab) closeGuests()
  if ('typingFx' in clean || 'mousePlay' in clean || 'rpgEnabled' in clean) applyKeyWatcher()
  if ('startOnLogin' in clean) applyLoginItem()
  if ('mascot' in clean && adventure) adventure.setMascot(config.mascot) // 換角色：正在打的戰鬥直接結束，不算輸
  if ('rpgEnabled' in clean && adventure) {
    if (config.rpgEnabled) adventure.start()
    else {
      adventure.stop()
      adventure.closeWindow()
    }
    if (tray) tray.setContextMenu(buildMenu()) // 選單裡的「冒險…」跟著出現、消失
  }
  if ('disabledPacks' in clean) skinsChanged = true
  if ('hiddenMascots' in clean || 'hiddenRegions' in clean) {
    if (adventure) adventure.setHidden(hiddenSets())
    // 桌面上這隻被藏起來：換成看得到的第一隻
    if (hiddenSets().mascots.includes(config.mascot)) applySettings({ mascot: firstVisibleMascot() }, { auto: true })
    if (guests.length) {
      closeGuests()
      toggleGuests()
    }
  }
  return true
}

// ---------------------------------------------------------------- 選單與設定視窗

/** 設定都搬到設定視窗了，選單只留入口。 */
function buildMenu() {
  return Menu.buildFromTemplate([
    { label: APP_LABEL, enabled: false },
    { type: 'separator' },
    ...(config.rpgEnabled ? [{ label: '冒險', click: openAdventure }] : []),
    { label: '造型包', click: () => skinEditor && skinEditor.open() },
    { label: '設定', click: () => openSettings() },
    { type: 'separator' },
    { label: '離開', click: () => { app.quit() } },
  ])
}

// 設定視窗的標題列（titleBarOverlay）：Windows 的標題列藏起來，最上面那條是設定視窗自己畫的，
// 右上角的縮小、關閉按鈕還是 Windows 的，只是換成跟內容一樣的顏色（settings.css 的 --bg、--text、--muted）。
// 明亮／黑暗由設定視窗告訴我們（settings:titlebar）；視窗沒在使用時按鈕的符號變淡，跟一般視窗一樣
const TITLEBAR_HEIGHT = 34
const TITLEBAR_COLORS = {
  light: { color: '#fff6ea', symbolColor: '#4a3a30', inactive: '#b7a495' },
  dark: { color: '#1f1d2e', symbolColor: '#f3eefc', inactive: '#7d7699' },
}
let settingsTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'

function applySettingsTitleBar() {
  if (!settingsWin || settingsWin.isDestroyed()) return
  const c = TITLEBAR_COLORS[settingsTheme]
  try {
    settingsWin.setTitleBarOverlay({
      color: c.color,
      symbolColor: settingsWin.isFocused() ? c.symbolColor : c.inactive,
      height: TITLEBAR_HEIGHT,
    })
    settingsWin.setBackgroundColor(c.color)
  } catch (_) { /* 舊版 Windows 不支援就維持原樣 */ }
}

/** inactive：打開但不搶焦點（開發時截圖用，見 devCommand）。 */
function openSettings({ inactive = false } = {}) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore()
    if (inactive) settingsWin.showInactive()
    else {
      settingsWin.show()
      settingsWin.focus()
    }
    return
  }
  const work = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  settingsWin = new BrowserWindow({
    width: 460,
    height: Math.min(820 + TITLEBAR_HEIGHT, work.height - 40), // 內容約 820px，加上自己畫的標題列
    useContentSize: true,
    resizable: true,
    minWidth: 380,
    minHeight: 420,
    maximizable: false,
    fullscreenable: false,
    title: `${APP_LABEL} 設定`,
    icon: pawIcon || mascotIcon(), // 兩個小腳掌；還沒畫好的話先用吉祥物
    autoHideMenuBar: true,
    // 畫面出來前的底色，跟設定視窗的明亮／黑暗一致才不會閃一下（settings.css 的 --bg）
    backgroundColor: TITLEBAR_COLORS[settingsTheme].color,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: TITLEBAR_COLORS[settingsTheme].color,
      symbolColor: TITLEBAR_COLORS[settingsTheme].symbolColor,
      height: TITLEBAR_HEIGHT,
    },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  settingsWin.setMenu(null)
  settingsWin.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 2) console.error(`[settings] ${source}:${line} ${message}`)
  })
  settingsWin.loadFile(path.join(__dirname, '..', 'renderer', 'settings.html'))
  // ready-to-show 有時候很晚才來、甚至不來（視窗就一直藏著），所以頁面載入完也顯示一次當保險
  const reveal = () => {
    if (settingsWin && !settingsWin.isDestroyed() && !settingsWin.isVisible()) {
      if (inactive) settingsWin.showInactive()
      else settingsWin.show()
    }
  }
  settingsWin.once('ready-to-show', reveal)
  settingsWin.webContents.once('did-finish-load', () => setTimeout(reveal, 300))
  settingsWin.on('closed', () => { settingsWin = null })
  settingsWin.on('focus', applySettingsTitleBar)
  settingsWin.on('blur', applySettingsTitleBar)
}

function settingsState() {
  const primaryId = screen.getPrimaryDisplay().id
  return {
    config,
    version: app.getVersion(),
    dev: !app.isPackaged, // 用 npm start 跑的時候才顯示彩蛋的測試按鈕
    displays: screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: `螢幕 ${i + 1}${d.id === primaryId ? '（主要）' : ''} — ${d.bounds.width}×${d.bounds.height}`,
      primary: d.id === primaryId,
    })),
    metrics: lastMetrics,
    // 藏起來的角色（吉祥物選單不顯示；在造型包視窗開關，見 skinsWindowState）
    content: { hidden: hiddenSets() },
    // 吉祥物選單裡的造型包角色（縮圖用 settings:packs 拿到的資料畫）
    packMascots: skinState.packs.flatMap((p) => p.characters.map((c) => ({ id: c.id, name: c.name, pack: p.name }))),
    // 繪圖方式：active 是這次啟動實際在用的；設定改了但還沒重新啟動的話 pending 是 true
    render: { ...startupRender, next: decideRender(config.renderMode).active },
  }
}

/** 造型包視窗要的資料：裝好的造型包、原本的地圖和角色（可以一個一個關）、有沒有改過要重新啟動。 */
function skinsWindowState() {
  return {
    config: { hiddenMascots: config.hiddenMascots, hiddenRegions: config.hiddenRegions, disabledPacks: config.disabledPacks, mascot: config.mascot },
    content: {
      regions: D.BUILTIN_REGIONS.map((r) => ({
        id: r,
        name: D.REGIONS[r].name,
        mascots: D.REGIONS[r].mascots.filter((id) => MASCOTS.includes(id)).map((id) => ({ id, name: D.MASCOTS[id].name })),
      })),
      hidden: hiddenSets(),
      packMascots: packMascots().length, // 這次載入的造型包角色有幾個（原本的可不可以全部關掉）
    },
    skins: { list: skinList(), changed: skinsChanged },
  }
}

function sendToSettings(channel, data) {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(channel, data)
}

// 打包後 README 在 asar 裡、而且別台電腦不一定有能開 .md 的程式，所以直接用對話框說明。
async function showTemperatureHelp() {
  const options = {
    type: 'info',
    title: APP_LABEL,
    message: '為什麼溫度顯示 N/A？',
    detail:
      'Windows 本身沒有提供通用的 CPU / GPU 溫度介面。筆電通常讀得到，' +
      '桌上型電腦多半需要核心驅動才能讀主機板上的感測器。\n\n' +
      '想看到溫度的話：\n' +
      '1. 下載並執行 LibreHardwareMonitor（免費開源）\n' +
      '2. 在 Options 勾選「WMI Provider」\n' +
      '3. 讓它留在背景執行\n\n' +
      '會自動偵測到，約 2 秒後就會出現溫度，不需要重開。\n' +
      '使用率不受影響，沒裝也一樣正常運作。',
    buttons: ['開啟 LibreHardwareMonitor 下載頁', '關閉'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }
  const parent = settingsWin && !settingsWin.isDestroyed() ? settingsWin : null
  const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
  if (response === 0) shell.openExternal('https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases')
}

function update(patch) {
  config = { ...config, ...patch }
  saveConfig()
  if (win && !win.isDestroyed()) win.webContents.send('config', config)
  sendToGuests('config', config)
  sendToSettings('settings:state', settingsState())
  if (skinEditor) skinEditor.pushState()
  if ('mascot' in patch) applyTrayMascot()
}

function pickLoad(state) {
  const cpu = state.cpu.load || 0
  const gpu = state.gpu.load
  if (config.source === 'gpu') return gpu === null ? cpu : gpu
  if (config.source === 'max') return gpu === null ? cpu : Math.max(cpu, gpu)
  return cpu
}

// ---------------------------------------------------------------- 啟動

// 只允許跑一份，否則會有好幾隻螃蟹疊在一起
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // 再開一次 exe 就是「把吉祥物找回來」：兩個入口都強制打開，順便打開設定視窗
  app.on('second-instance', (_e, argv) => {
    if (!app.isPackaged && devCommand(argv)) return
    applySettings({ showCrab: true, showTray: true })
    openSettings()
  })

  app.whenReady().then(() => {
    loadConfig()
    loadSkins()
    scheduleSalmonHatch()
    applyLoginItem()
    createWindow()
    createTray() // 一直都在：「在右下角顯示小圖示」關掉時是收進 ^ 裡面
    initAdventure()
    skinEditor = createSkinEditor({
      userData: () => app.getPath('userData'),
      icon: () => pawIcon || mascotIcon(),
      theme: () => settingsTheme,
      titlebar: { colors: TITLEBAR_COLORS, height: TITLEBAR_HEIGHT },
      state: skinsWindowState,
      update: (patch) => applySettings(patch),
      importSkin: (parent, file) => importSkin(file, parent),
      installExample: (parent) => installExampleSkin(parent),
      exportExample: (parent) => exportExampleSkin(parent),
      removeSkin: (id, parent) => removeSkin(id, parent),
      openSkinsFolder: () => {
        const dir = skins.skinsDir(app.getPath('userData'))
        fs.mkdirSync(dir, { recursive: true })
        shell.openPath(dir)
      },
      relaunch,
      changed: () => {
        skinsChanged = true
        if (skinEditor) skinEditor.pushState()
      },
      // 複製出來的造型包先停用（同樣的地圖、角色才不會有兩份），做好了在清單打開
      disablePack: (id) => {
        if (!config.disabledPacks.includes(id)) update({ disabledPacks: [...config.disabledPacks, id] })
      },
    })

    metrics = new Metrics({ probeScript: probeScriptPath() })
    metrics.on('update', (state) => {
      currentLoad = pickLoad(state)
      // 送出去時 IPC 本來就會複製一份，這裡不用再拷貝；每 0.5 秒一次（CPU 取樣），其他數字大約 2～3 秒才變
      lastMetrics = { ...state, load: currentLoad }
      refreshTrayIcon(currentLoad)
      if (win && !win.isDestroyed()) win.webContents.send('metrics', lastMetrics)
      sendToGuests('metrics', lastMetrics)
      sendToSettings('settings:metrics', lastMetrics)
      recordHistory(state)
      sendLeisure() // GPU 負載變高（開始玩吃顯示卡的東西）就不玩
      if (tray) {
        // 提示的文字沒變就不重設，省一次系統呼叫
        const tip = trayTip(state)
        if (tip !== lastTrayTip) {
          lastTrayTip = tip
          tray.setToolTip(tip)
        }
      }
    })
    metrics.start()

    const onDisplaysChanged = () => {
      if (config.showCrab) positionWindow()
      sendToSettings('settings:state', settingsState())
    }
    screen.on('display-metrics-changed', onDisplaysChanged)
    screen.on('display-added', onDisplaysChanged)
    screen.on('display-removed', onDisplaysChanged)

    // 有些全螢幕程式會把自己推到更上層，定期把吉祥物頂回最前面
    setInterval(() => {
      if (win && !win.isDestroyed() && win.isVisible() && !interactive) win.setAlwaysOnTop(true, 'screen-saver')
    }, 10000)
    startCursorPoll()
    // 使用者多久沒碰鍵盤滑鼠（秒），吉祥物太久沒動作就去睡覺；Electron 內建的，不用另外的程序
    setInterval(() => {
      if (!config.showCrab) return
      const idle = powerMonitor.getSystemIdleTime()
      if (win && !win.isDestroyed()) win.webContents.send('idle', idle)
      sendToGuests('idle', idle)
    }, IDLE_POLL_MS)
    // 從睡眠恢復、解除鎖定之後：滑鼠鉤子可能被拿掉、視窗可能被蓋到下面，等系統穩定一點再重新接好
    for (const event of ['resume', 'unlock-screen']) {
      powerMonitor.on(event, () => setTimeout(refreshMouse, 2000))
    }
  })

  // 註冊這個監聽器（即使什麼都不做）就會取消 Electron 的自動結束，讓程式常駐在背景
  app.on('window-all-closed', () => {})
  app.on('before-quit', () => {
    if (adventure) adventure.flush() // 冒險的進度一定要存
    if (metrics) metrics.stop()
    windowWatcher.stop()
    keyWatcher.stop()
    closeGuests()
  })

  // 「呼叫所有生物」叫出來的客人跑的是同一份 renderer，但不接滑鼠、不能拖，牠們送來的這些都不理
  const fromMascot = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents
  // 吉祥物視窗和「呼叫所有生物」叫出來的客人（客人也要讀設定、版面、造型包；客人也可能是造型包角色）
  const fromMascotOrGuest = (e) => fromMascot(e) || guests.some((g) => !g.isDestroyed() && e.sender === g.webContents)
  // 設定視窗：只有它能改設定、結束、重新啟動（每個 IPC 都看是哪個視窗送來的）
  const fromSettings = (e) => !!settingsWin && !settingsWin.isDestroyed() && e.sender === settingsWin.webContents
  ipcMain.on('set-interactive', (e, value) => { if (fromMascot(e)) setInteractive(!!value) })
  // 吉祥物附近的範圍（螢幕座標）：游標在裡面才轉送滑鼠移動，見 applyPassThrough
  ipcMain.on('hot-zone', (e, z) => {
    if (!fromMascot(e)) return
    hotZone = z && [z.x1, z.y1, z.x2, z.y2].every(Number.isFinite) ? { x1: z.x1, y1: z.y1, x2: z.x2, y2: z.y2 } : null
  })
  // 吉祥物視窗發現游標一直在動、卻收不到滑鼠事件（鉤子被拿掉了）：重新接好，最多 10 秒一次
  ipcMain.on('refresh-mouse', (e) => {
    if (fromMascot(e) && !interactive && Date.now() - lastMouseRefresh > 10000) refreshMouse()
  })
  // 吉祥物身上的右鍵選單直接掛在吉祥物視窗上，不依賴 tray
  ipcMain.on('show-menu', (e) => {
    if (!fromMascot(e)) return
    menuOpen = true
    // 視窗平常不能取得焦點（不搶目前視窗的焦點），但選單所屬的程式要在前景，點選單外面才會關掉，
    // 所以開選單時暫時讓它可以取得焦點，關掉後再改回來。
    // Windows 上 setFocusable(true) 會順便讓視窗出現在工具列，要馬上再藏起來
    win.setFocusable(true)
    win.setSkipTaskbar(true)
    win.focus()
    buildMenu().popup({
      window: win,
      callback: () => {
        menuOpen = false
        if (win && !win.isDestroyed()) win.setFocusable(false)
      },
    })
  })
  ipcMain.on('open-settings', (e) => { if (fromMascot(e)) openSettings() })
  ipcMain.handle('get-config', (e) => (fromMascotOrGuest(e) ? config : null))
  // 造型包：吉祥物視窗啟動時拿到載入了哪些造型包，圖用到才一張一張要
  ipcMain.handle('mascot:packs', (e) => (fromMascotOrGuest(e) ? skinState.packs : []))
  ipcMain.handle('mascot:sheet', (e, packId, sheetId) => {
    if (!fromMascotOrGuest(e) || typeof packId !== 'string' || typeof sheetId !== 'string') return null
    return skins.sheetDataUrl(app.getPath('userData'), skinState.packs, packId, sheetId)
  })
  ipcMain.handle('get-layout', (e) => (fromMascotOrGuest(e) ? layout : null))
  ipcMain.on('set-expanded', (e, value) => {
    if (!fromMascot(e) || !!value === expanded) return
    expanded = !!value
    positionWindow()
  })
  // 吉祥物放開並落地後：記住牠在哪台螢幕，視窗縮回那台
  ipcMain.on('drop-on-display', (e, id) => {
    if (!fromMascot(e)) return
    const found = screen.getAllDisplays().find((d) => d.id === id)
    expanded = false
    if (found) update({ displayId: found.id })
    positionWindow()
  })

  // 設定視窗
  ipcMain.handle('settings:get', (e) => (fromSettings(e) ? settingsState() : null))
  ipcMain.handle('settings:update', (e, patch) => (fromSettings(e) ? { ok: applySettings(patch), state: settingsState() } : { ok: false }))
  ipcMain.on('settings:temp-help', (e) => { if (fromSettings(e)) showTemperatureHelp() })
  ipcMain.on('settings:open-adventure', (e) => { if (fromSettings(e)) openAdventure() })
  ipcMain.on('settings:quit', (e) => { if (fromSettings(e)) app.quit() })
  // 設定視窗切換明亮／黑暗（或跟著 Windows 變了）：標題列跟著換色
  ipcMain.on('settings:titlebar', (e, theme) => {
    if (!fromSettings(e)) return
    settingsTheme = theme === 'light' ? 'light' : 'dark'
    applySettingsTitleBar()
  })
  // 設定視窗的吉祥物選單：造型包角色的縮圖
  ipcMain.handle('settings:packs', (e) => (fromSettings(e) ? skinState.packs : []))
  ipcMain.handle('settings:history', (e) => (fromSettings(e) ? history : []))
  ipcMain.handle('settings:sheet', (e, packId, sheetId) => {
    if (!fromSettings(e) || typeof packId !== 'string' || typeof sheetId !== 'string') return null
    return skins.sheetDataUrl(app.getPath('userData'), skinState.packs, packId, sheetId)
  })
  ipcMain.on('settings:skin-editor', (e) => {
    if (fromSettings(e) && skinEditor) skinEditor.open()
  })
  ipcMain.on('settings:relaunch', (e) => { if (fromSettings(e)) relaunch() })
  // 吉祥物視窗告訴我們魚卵生在哪裡（螢幕座標），重新開程式時才放得回原位
  ipcMain.on('salmon-egg-x', (e, x) => {
    if (fromMascot(e) && config.salmonEgg && Number.isFinite(x)) update({ salmonEgg: { ...config.salmonEgg, x } })
  })
  // 彩蛋的測試按鈕（開發時才有）
  ipcMain.on('settings:test-egg', (e, name) => {
    if (!fromSettings(e)) return
    // 冒險模式的測試：快轉、讓頭目出現、冒提示（見 adventure.js 的 test）
    if (!app.isPackaged && typeof name === 'string' && name.startsWith('rpg-')) {
      if (adventure) adventure.test(name)
      return
    }
    if (app.isPackaged || !['dizzy', 'shake', 'rest', 'faint', 'holiday', 'feast', 'hatch', 'scoop', 'friends', 'typing', 'sleep', 'play', 'all'].includes(name)) return
    if (name === 'all') {
      if (config.showCrab) toggleGuests() // 桌面上的吉祥物關掉時不叫
      return
    }
    // 換角色觸發的劇情：先換成前一隻，過一下再換成後一隻
    const SCENES = { feast: ['salmon', 'bear'], scoop: ['spoonbill', 'crab'], friends: ['turtle', 'dolphin'] }
    if (SCENES[name]) {
      if (name === 'feast' && config.salmonEgg) {
        // 黑熊吃鮭魚：還有魚卵的話先讓它孵化，才能換成鮭魚
        update({ salmonEgg: null })
        scheduleSalmonHatch()
      }
      const [from, to] = SCENES[name]
      applySettings({ mascot: from })
      setTimeout(() => applySettings({ mascot: to }), 2500)
      return
    }
    if (name === 'hatch') {
      // 魚卵 2 秒後孵化
      if (config.salmonEgg) {
        update({ salmonEgg: { ...config.salmonEgg, hatchAt: Date.now() + 2000 } })
        scheduleSalmonHatch()
      }
      return
    }
    if (win && !win.isDestroyed()) win.webContents.send('egg', name)
    sendToGuests('egg', name) // 叫出所有生物的時候大家一起做
  })
}

/**
 * 開發時的檢查工具（打包後不理）：再跑一次 `electron . --dev-shot=分頁` 會打開冒險視窗、切到那一頁，
 * 把那個視窗（只有那個視窗）截圖存到專案的 .tmp/；`--dev-test=rpg-hour` 之類的跟設定視窗的測試按鈕一樣。
 * 不用動到滑鼠鍵盤就能看畫面。
 */
function devCommand(argv) {
  const arg = (name) => {
    const a = argv.find((x) => x.startsWith(`--${name}=`))
    return a ? a.slice(name.length + 3) : null
  }
  const imp = arg('dev-import-skin')
  if (imp) {
    const p = path.resolve(app.getAppPath(), imp)
    if (p.startsWith(path.join(app.getAppPath(), '.tmp'))) importSkin(p).then((r) => console.log('[dev-import-skin]', JSON.stringify({ ok: r.ok, id: r.id, errors: r.errors })))
    return true
  }
  const edit = arg('dev-editor-open')
  if (edit && skinEditor) {
    // 在編輯器打開 skins 裡的某個造型包（id）
    skinEditor.open({ inactive: true })
    console.log('[dev-editor-open]', JSON.stringify({ ok: skinEditor.devOpen(edit).ok }))
    return true
  }
  const active = arg('dev-rpg-active')
  if (active && adventure) {
    // 只換冒險裡的主角（桌面上的吉祥物不變），測造型包角色的戰鬥用；改任何設定就換回桌面上那隻
    if (D.MASCOTS[active]) adventure.setMascot(active)
    return true
  }
  const test = arg('dev-test')
  if (test && adventure) {
    if (test.startsWith('rpg-')) adventure.test(test)
    else if (test === 'all') { if (config.showCrab) toggleGuests() } // 呼叫所有生物（再一次就叫回去）
    else if (win && !win.isDestroyed()) win.webContents.send('egg', test)
    return true
  }
  const shot = arg('dev-shot')
  if (!shot) return false
  // 截圖前在頁面上跑的程式：--dev-js=…，或程式太長、塞不進命令列的時候 --dev-jsfile=.tmp/x.js（只讀專案裡的 .tmp）
  const devJs = () => {
    const file = arg('dev-jsfile')
    if (file) {
      const p = path.resolve(app.getAppPath(), file)
      if (p.startsWith(path.join(app.getAppPath(), '.tmp'))) return fs.readFileSync(p, 'utf8')
    }
    return arg('dev-js')
  }
  const name = shot.replace(/[^a-z0-9-]/gi, '')
  const out = (i) => path.join(app.getAppPath(), '.tmp', `shot-${name}${i ? `-${i + 1}` : ''}.png`)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  // 冒險視窗的內容比視窗長：一段一段往下捲，存成 shot-分頁.png、shot-分頁-2.png……
  const capture = (w, js, close) => setTimeout(async () => {
    try {
      if (js) await w.webContents.executeJavaScript(js)
      await wait(900)
      const pages = close ? await w.webContents.executeJavaScript(
        `(() => { const s = document.getElementById('scroll'); return s ? Math.min(6, Math.ceil(s.scrollHeight / s.clientHeight)) : 1 })()`) : 1
      for (let i = 0; i < pages; i++) {
        if (i) {
          await w.webContents.executeJavaScript(`document.getElementById('scroll').scrollTop = ${i} * (document.getElementById('scroll').clientHeight - 40)`)
          await wait(400)
        }
        const image = await w.webContents.capturePage()
        fs.writeFileSync(out(i), image.toPNG())
        console.log(`[dev-shot] ${out(i)}`)
      }
    } catch (err) {
      console.error('[dev-shot] 失敗：', err)
    }
    if (close && !w.isDestroyed()) w.close()
  }, 1500)
  if (shot.startsWith('mascot')) {
    // 桌面上的吉祥物：--dev-shot=mascot-名字，可以配 --dev-js 先擺好姿勢（例如放到牆上）
    if (win && !win.isDestroyed()) capture(win, devJs())
  } else if (shot.startsWith('editor')) {
    // 造型包編輯器：--dev-shot=editor-名字，配 --dev-js 先切到哪一頁；開著不關
    if (skinEditor) capture(skinEditor.open({ inactive: true }), devJs(), false)
  } else if (shot.startsWith('settings')) {
    // 設定視窗：--dev-shot=settings-skins 打開設定視窗（不搶焦點）、切到那一頁，截完就關掉
    const tab = shot.split('-')[1] || 'mascot'
    const wasOpen = settingsWin && !settingsWin.isDestroyed()
    openSettings({ inactive: true })
    capture(settingsWin, `showTab(${JSON.stringify(tab)});${devJs() || ''}`, !wasOpen)
  } else if (adventure) {
    // 冒險視窗的分頁；打開但不搶焦點，截完就關掉。js 是截圖前在頁面上跑的（例如打開某件裝備的小視窗）
    // shot=current：使用者已經開著的冒險視窗，照原樣截目前看到的那一段，不換頁也不關
    if (shot === 'current') {
      if (adventure.isOpen()) capture(adventure.openWindow({ inactive: true }), null, false)
      return true
    }
    const js = devJs()
    const w = adventure.openWindow({ inactive: true })
    capture(w, `showTab(${JSON.stringify(shot.split('-')[0])});${js || ''}`, true)
  }
  return true
}

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`逾時 ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// Windows 小圖示的提示最多 127 個字，超過會被切掉
const TRAY_TIP_MAX = 127
let lastTrayTip = null // 上一次設定的提示文字（重新建立小圖示時清掉）

/** 右下角小圖示的提示：一項一行，放不下的時候從最後面（最吃 CPU 的程式）開始省略。 */
function trayTip(state) {
  const gpu = state.gpu
  const vram = gpu.vramTotal ? `  VRAM ${Format.usedOfTotal(gpu.vramUsed, gpu.vramTotal)}` : ''
  const battery = Format.battery(state.battery)
  const top = state.topCpu[0]
  const lines = [
    `CPU ${Format.percent(state.cpu.load)}  ${Format.temp(state.cpu.temp) || 'N/A'}`,
    `GPU ${Format.percent(gpu.load)}  ${Format.temp(gpu.temp) || 'N/A'}${vram}`,
    `記憶體 ${Format.percent(state.mem.load)}  ${Format.usedOfTotal(state.mem.used, state.mem.total)}`,
    `網路 ${Format.net(state.net)}`,
    battery && `電池 ${battery}`,
    top && `最吃 CPU：${top.name} ${Format.percent(top.cpu)}`,
  ].filter(Boolean)
  let tip = ''
  for (const line of lines) {
    const next = tip ? `${tip}\n${line}` : line
    if (next.length > TRAY_TIP_MAX) break
    tip = next
  }
  return tip
}
