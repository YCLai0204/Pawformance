'use strict'

/**
 * 設定檔（%APPDATA%\Pawformance\settings.json）：預設值、讀進來時整理壞掉或過時的值、安全地寫回去、
 * 改名前的舊設定搬過來；還有啟動前就要決定的繪圖方式。
 * 改設定的規則（SETTING_RULES）和套用（applySettings）要看程式現在的狀態，留在 main.js。
 *
 * 從 main.js 拆出來（2026-12-10）。不碰 Electron 的 app：資料夾由 main.js 傳進來。
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

const skins = require('./skins')
// 冒險模式的資料（每張地圖），讀設定時過濾認不得的地圖
const D = require('../renderer/rpg-data')

const APP_NAME = 'Pawformance'       // 設定資料夾、開機啟動的登錄檔項目、單一執行個體鎖都用這個
const APP_LABEL = '爪印 Pawformance' // 畫面上看到的名字：視窗標題、小圖示的提示、選單
// 改名前用過的名字（新的在前）：設定資料夾還沒有設定檔時，從第一個有的複製一份過來；
// 舊名字的開機啟動項目也會清掉，免得開機時舊版 exe 也跟著跑起來
const LEGACY_NAMES = ['Monitor-CPU', 'crab-monitor']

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
  showHistory: true,      // 設定視窗「監控」分頁每一項底下畫最近 5 分鐘的小折線圖
  renderMode: 'auto',     // 繪圖方式：'auto' 依核心數自動選 | 'cpu' 省 GPU（關掉硬體加速）| 'gpu' 用顯示卡；重新啟動才生效
  promotedTrayPaths: [],  // 已經自動設成「直接顯示在右下角」過的 exe 路徑
  salmonEgg: null,        // 彩蛋：黑熊吃掉鮭魚後留下的魚卵 { hatchAt: 孵化時間(ms), x: 螢幕座標 | null }，孵化前不能選鮭魚
  rpgEnabled: true,       // 冒險模式：桌面上那隻在背景升級、打怪，閒著的去探險挖寶（見 adventure.js）；關掉就完全不跑
  hiddenMascots: [],      // 關掉不顯示的角色（造型包視窗「原本的地圖和角色」）：不出現在桌面、角色列表、探險；進度留著
  hiddenRegions: [],      // 關掉不顯示的地圖：那張地圖的角色也一起藏起來
  disabledPacks: [],      // 停用的造型包 id（裝好的造型包預設都啟用；改了要重新啟動才生效）
}

// 有哪些吉祥物。新增動物時加在這裡，畫法與動作寫在 renderer，設定視窗的說明寫在 settings.js 的 MASCOTS
const MASCOTS = ['crab', 'bird', 'bear', 'spoonbill', 'turtle', 'pangolin', 'salmon', 'dolphin']
// 水生動物不會到其他視窗上，選牠們的時候不用盯著其他視窗
const NO_WINDOW_MASCOTS = ['turtle', 'salmon', 'dolphin']

/** 造型包的角色（id 是「造型包 id:角色 id」）。 */
const isPackMascot = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,31}:[a-z0-9][a-z0-9_-]{0,39}$/.test(id)

/** 停用的造型包清單：都是合法的造型包 id、不重複。 */
const validPackIds = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && skins.PACK_ID.test(x)) && new Set(v).size === v.length

const configPath = (userData) => path.join(userData, 'settings.json')

function migrateLegacySettings(userData, appData) {
  // 設定視窗自己記的東西（明亮／黑暗、上次開的分頁）存在 Local Storage，跟設定檔分開搬
  const storage = path.join(userData, 'Local Storage')
  if (!fs.existsSync(storage)) {
    for (const dir of LEGACY_NAMES) {
      const legacy = path.join(appData, dir, 'Local Storage')
      if (!fs.existsSync(legacy)) continue
      try { fs.cpSync(legacy, storage, { recursive: true }) } catch (_) { /* 搬不過來就從預設開始 */ }
      break
    }
  }
  const file = configPath(userData)
  if (fs.existsSync(file)) return
  for (const dir of LEGACY_NAMES) {
    const legacy = path.join(appData, dir, 'settings.json')
    if (!fs.existsSync(legacy)) continue
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      // 用複製不用搬移：舊版 exe 如果還在用，它的設定不會不見
      fs.copyFileSync(legacy, file)
    } catch (_) { /* 搬不過來就用預設值 */ }
    return
  }
}

/** 讀設定檔（沒有的話先從舊名字的資料夾搬），整理過再回傳；讀不到就是預設值。 */
function loadConfig(userData, appData) {
  migrateLegacySettings(userData, appData)
  let config
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(userData), 'utf8'))
    config = { ...DEFAULTS, ...raw }
    // 舊版的活動範圍叫 flyMode（'bar' | 'free'），換成通用的開關
    if (raw.roamScreen === undefined && raw.flyMode !== undefined) config.roamScreen = raw.flyMode === 'free'
    delete config.flyMode
  } catch (_) {
    config = { ...DEFAULTS }
  }
  // 造型包的角色要等造型包讀進來才知道有沒有（見 main.js 的 loadSkins）
  if (!MASCOTS.includes(config.mascot) && !isPackMascot(config.mascot)) config.mascot = DEFAULTS.mascot
  config.hiddenMascots = Array.isArray(config.hiddenMascots) ? [...new Set(config.hiddenMascots.filter((id) => MASCOTS.includes(id)))] : []
  config.hiddenRegions = Array.isArray(config.hiddenRegions) ? [...new Set(config.hiddenRegions.filter((r) => D.BUILTIN_REGIONS.includes(r)))] : []
  if (!validPackIds(config.disabledPacks)) config.disabledPacks = []
  // 一隻都看不到、桌面上這隻被藏起來：等讀完造型包再處理（main.js 的 ensureVisibleMascot）
  const egg = config.salmonEgg
  if (!egg || typeof egg.hatchAt !== 'number' || egg.hatchAt <= Date.now()) config.salmonEgg = null // 關著的時候孵化了
  return config
}

/**
 * 先寫成 settings.json.tmp 再改名蓋過去（跟冒險存檔一樣）：寫到一半當機、斷電，原本的設定檔還是好的，
 * 不會整份變回預設值。改名遇到防毒、索引抓著檔案會等一下再試（skins.renameRetry）。
 */
function saveConfig(userData, config) {
  const file = configPath(userData)
  const tmp = `${file}.tmp`
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2))
    skins.renameRetry(tmp, file)
  } catch (_) { /* 設定存不起來不是致命問題 */ }
}

// ---------------------------------------------------------------- 繪圖方式

/**
 * 吉祥物是一片透明視窗，每畫一格 Windows 都要重新合成整片視窗。用顯示卡畫的話，內建顯示卡
 * 光這個程式就要用掉約一成的 GPU；改成用 CPU 畫（關掉硬體加速），GPU 大約再省一半，
 * 代價是 CPU 多用一點（20 個邏輯核心的桌機上大約半顆核心）。
 *
 * 'auto' 依邏輯核心數決定：核心夠多 CPU 多用一點感覺不到，就省 GPU；核心少（入門款筆電）就用顯示卡。
 * 硬體加速只能在程式啟動前決定，所以 main.js 一開始就直接讀設定檔，改了要重新啟動才會生效。
 */
const RENDER_AUTO_MIN_CORES = 8

function readRenderModeEarly(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(userData), 'utf8'))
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

module.exports = {
  APP_NAME,
  APP_LABEL,
  LEGACY_NAMES,
  DEFAULTS,
  MASCOTS,
  NO_WINDOW_MASCOTS,
  isPackMascot,
  validPackIds,
  loadConfig,
  saveConfig,
  readRenderModeEarly,
  decideRender,
}
