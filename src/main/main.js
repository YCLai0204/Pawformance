'use strict'

const { app, BrowserWindow, Menu, ipcMain, screen, powerMonitor } = require('electron')
const fs = require('fs')
const path = require('path')

const { Metrics } = require('./metrics')
const { WindowWatcher, computeWindowShapes } = require('./window-watcher')
const { KeyWatcher } = require('./key-watcher')
const { createAdventure } = require('./adventure')
const { createSkinEditor } = require('./skin-editor')
const { createTrayIcon } = require('./tray')
const { createSettingsWindow, TITLEBAR_HEIGHT, TITLEBAR_COLORS } = require('./settings-window')
const { createSkinPacks } = require('./skin-packs')
const { createDevTools } = require('./dev-tools')
const { scheduleTempCleanup } = require('./temp-cleanup')
const {
  APP_NAME, APP_LABEL, LEGACY_NAMES, DEFAULTS, MASCOTS, NO_WINDOW_MASCOTS,
  isPackMascot, validPackIds, loadConfig: readConfig, saveConfig: writeConfig, readRenderModeEarly, decideRender,
} = require('./config')

// 設定資料夾固定叫 Pawformance，不隨 package.json 的 name 或打包工具的預設而變。
// 單一執行個體鎖也是跟著這個資料夾走，所以要在 requestSingleInstanceLock 之前設定。
app.setName(APP_NAME)
app.setPath('userData', path.join(app.getPath('appData'), APP_NAME))

// 繪圖方式（用顯示卡還是 CPU 畫，見 config.js）：硬體加速只能在程式啟動前決定
const startupRender = decideRender(readRenderModeEarly(app.getPath('userData')))
if (startupRender.active === 'cpu') app.disableHardwareAcceleration()

const BAR_HEIGHT = 360 // 視窗高度：吉祥物 + 上方的數值氣泡 + 被拖起來或小鳥飛起來的空間

// 冒險模式的資料（地圖、每隻屬於哪張地圖），關掉角色、地圖的時候要用
const D = require('../renderer/rpg-data')

/** 這次啟動載入的造型包角色。 */
function packMascots() {
  return skinPacks.mascots()
}

/** 造型包的角色（這次有載入的）。 */
function packChar(id) {
  return skinPacks.char(id)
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
  disabledPacks: validPackIds,
}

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
    down: state.net.down,
    up: state.net.up,
  }
  // 顯示卡記憶體：每張顯示卡一個 vram0、vram1…（照 probe.ps1 給的順序）
  gpu.vram.forEach((v, i) => { point[`vram${i}`] = (v.used / v.total) * 100 })
  history.push(point)
  while (history.length && t - history[0].t > HISTORY_MS) history.shift()
  sendToSettings('settings:history-point', point)
}

let config = { ...DEFAULTS }
let currentLoad = 0
let interactive = false
let menuOpen = false // 吉祥物身上的右鍵選單開著
let expanded = false // 拖曳中：視窗展開成涵蓋所有螢幕
let layout = null // 最後一次算出的視窗尺寸與工具列高度；renderer 太晚載入來不及收 layout 事件時主動來問
const windowWatcher = new WindowWatcher()
const keyWatcher = new KeyWatcher()
let lastPerchesJson = ''
let adventure = null // 冒險模式（adventure.js），設定讀進來之後才建立
let skinEditor = null // 造型包編輯器（skin-editor.js），第一次打開才開視窗

// 右下角的小圖示（tray.js）：tray.create() 之後才真的有圖示（app 準備好之後）
const tray = createTrayIcon({
  label: APP_LABEL,
  mascots: MASCOTS,
  config: () => config,
  update,
  mascotWindow: () => win,
  load: () => currentLoad,
  isPackMascot,
  packChar,
  menu: buildMenu,
  onClick: () => openSettings(),
  onWindowIcon: (icon) => settingsWindow.setIcon(icon),
})

// 設定視窗（settings-window.js）
const settingsWindow = createSettingsWindow({
  label: APP_LABEL,
  icon: () => tray.windowIcon(),
})

// 造型包（skin-packs.js）：這次載入的、匯入、範例、刪除
const skinPacks = createSkinPacks({
  userData: () => app.getPath('userData'),
  config: () => config,
  update,
})

// 開發時的檢查工具（dev-tools.js）：--dev-* 參數、設定視窗的測試按鈕；打包後不理
const devTools = createDevTools({
  config: () => config,
  update,
  applySettings: (patch) => applySettings(patch),
  scheduleSalmonHatch,
  toggleGuests,
  sendToMascots: (channel, data) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, data)
    sendToGuests(channel, data)
  },
  mascotWindow: () => win,
  openSettings: (opts) => openSettings(opts),
  settingsWindow: () => settingsWindow.window(),
  adventure: () => adventure,
  skinEditor: () => skinEditor,
  importSkin: (p) => skinPacks.importPack(p),
})

function loadConfig() {
  config = readConfig(app.getPath('userData'), app.getPath('appData'))
}

function saveConfig() {
  writeConfig(app.getPath('userData'), config)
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
    tray.prepareIcons()
      .then(() => tray.applyMascot())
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

/** 啟動時讀造型包，把內容加進冒險模式的清單（要在冒險模式讀存檔之前）。 */
function loadSkins() {
  skinPacks.load()
  // 桌面上是造型包的角色、但這次沒載入（停用、刪掉、壞掉）或被藏起來：換成看得到的第一隻；一隻都沒有就讓螃蟹回來
  ensureVisibleMascot()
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

function initAdventure() {
  adventure = createAdventure({
    userData: () => app.getPath('userData'),
    focus: rpgFocus,
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    sendFx: sendRpgFx,
    dev: () => !app.isPackaged,
    appLabel: APP_LABEL,
    windowIcon: () => tray.windowIcon(),
    titlebarColors: TITLEBAR_COLORS,
    titlebarHeight: TITLEBAR_HEIGHT,
    initialTheme: () => settingsWindow.theme(),
    packs: () => skinPacks.packs(),
    sheet: (packId, sheetId) => skinPacks.sheet(packId, sheetId),
    background: (packId, file) => skinPacks.background(packId, file),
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
  if ('showTray' in clean) tray.applyVisibility() // 直接顯示 / 收進 ^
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
    tray.refreshMenu() // 選單裡的「冒險」跟著出現、消失
  }
  if ('disabledPacks' in clean) skinPacks.markChanged()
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

/** inactive：打開但不搶焦點（開發時截圖用，見 dev-tools.js）。回傳設定視窗。 */
function openSettings({ inactive = false } = {}) {
  return settingsWindow.open({ inactive })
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
    packMascots: skinPacks.packs().flatMap((p) => p.characters.map((c) => ({ id: c.id, name: c.name, pack: p.name }))),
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
    skins: { list: skinPacks.list(), changed: skinPacks.changed() },
  }
}

function sendToSettings(channel, data) {
  settingsWindow.send(channel, data)
}

function update(patch) {
  config = { ...config, ...patch }
  saveConfig()
  if (win && !win.isDestroyed()) win.webContents.send('config', config)
  sendToGuests('config', config)
  sendToSettings('settings:state', settingsState())
  if (skinEditor) skinEditor.pushState()
  if ('mascot' in patch) tray.applyMascot()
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
    if (!app.isPackaged && devTools.command(argv)) return
    applySettings({ showCrab: true, showTray: true })
    openSettings()
  })

  app.whenReady().then(() => {
    loadConfig()
    loadSkins()
    scheduleSalmonHatch()
    applyLoginItem()
    scheduleTempCleanup(app.isPackaged) // 清掉舊版留在 %TEMP% 的整份程式
    createWindow()
    tray.create() // 一直都在：「在右下角顯示小圖示」關掉時是收進 ^ 裡面
    initAdventure()
    skinEditor = createSkinEditor({
      userData: () => app.getPath('userData'),
      icon: () => tray.windowIcon(),
      theme: () => settingsWindow.theme(),
      titlebar: { colors: TITLEBAR_COLORS, height: TITLEBAR_HEIGHT },
      state: skinsWindowState,
      update: (patch) => applySettings(patch),
      importSkin: (parent, file) => skinPacks.importPack(file, parent),
      installExample: (parent) => skinPacks.installExample(parent),
      exportExample: (parent) => skinPacks.exportExample(parent),
      removeSkin: (id, parent) => skinPacks.remove(id, parent),
      openSkinsFolder: () => skinPacks.openFolder(),
      relaunch,
      changed: () => {
        skinPacks.markChanged()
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
      tray.refreshLoad(currentLoad)
      if (win && !win.isDestroyed()) win.webContents.send('metrics', lastMetrics)
      sendToGuests('metrics', lastMetrics)
      sendToSettings('settings:metrics', lastMetrics)
      recordHistory(state)
      sendLeisure() // GPU 負載變高（開始玩吃顯示卡的東西）就不玩
      tray.showMetrics(state) // 小圖示的提示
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
  const fromSettings = (e) => settingsWindow.isSender(e)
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
  ipcMain.handle('mascot:packs', (e) => (fromMascotOrGuest(e) ? skinPacks.packs() : []))
  ipcMain.handle('mascot:sheet', (e, packId, sheetId) => {
    if (!fromMascotOrGuest(e) || typeof packId !== 'string' || typeof sheetId !== 'string') return null
    return skinPacks.sheet(packId, sheetId)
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
  ipcMain.on('settings:temp-help', (e) => { if (fromSettings(e)) settingsWindow.showTemperatureHelp() })
  ipcMain.on('settings:open-adventure', (e) => { if (fromSettings(e)) openAdventure() })
  ipcMain.on('settings:quit', (e) => { if (fromSettings(e)) app.quit() })
  // 設定視窗切換明亮／黑暗（或跟著 Windows 變了）：標題列跟著換色
  ipcMain.on('settings:titlebar', (e, theme) => {
    if (fromSettings(e)) settingsWindow.setTheme(theme)
  })
  // 設定視窗的吉祥物選單：造型包角色的縮圖
  ipcMain.handle('settings:packs', (e) => (fromSettings(e) ? skinPacks.packs() : []))
  ipcMain.handle('settings:history', (e) => (fromSettings(e) ? history : []))
  ipcMain.handle('settings:sheet', (e, packId, sheetId) => {
    if (!fromSettings(e) || typeof packId !== 'string' || typeof sheetId !== 'string') return null
    return skinPacks.sheet(packId, sheetId)
  })
  ipcMain.on('settings:skin-editor', (e) => {
    if (fromSettings(e) && skinEditor) skinEditor.open()
  })
  ipcMain.on('settings:relaunch', (e) => { if (fromSettings(e)) relaunch() })
  // 吉祥物視窗告訴我們魚卵生在哪裡（螢幕座標），重新開程式時才放得回原位
  ipcMain.on('salmon-egg-x', (e, x) => {
    if (fromMascot(e) && config.salmonEgg && Number.isFinite(x)) update({ salmonEgg: { ...config.salmonEgg, x } })
  })
  // 彩蛋的測試按鈕（開發時才有，見 dev-tools.js）
  ipcMain.on('settings:test-egg', (e, name) => { if (fromSettings(e)) devTools.testEgg(name) })
}
