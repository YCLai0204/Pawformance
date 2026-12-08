'use strict'

/**
 * 冒險模式在主程序這一邊（企劃見 docs/rpg.md）：
 *   - 每 5 秒推進一次遊戲（rpg/engine.js），依使用者在做什麼給經驗倍率
 *   - 存檔（rpg/save.js）：有變化就在幾秒內存，離開時一定存
 *   - 冒險視窗（adventure.html）和它的 IPC
 *   - 有事情發生時請吉祥物視窗冒提示（升級、掉寶、夥伴探險回來、轉生、打輸頭目打盹）
 * 跟 Electron 主程序其他部分的關係都從 hooks 進來，main.js 只要接幾個點。
 */

const { BrowserWindow, ipcMain, screen } = require('electron')
const path = require('path')
const { Rpg, ACTIVITY_NAME } = require('./rpg/engine')
const { loadSave, writeSave } = require('./rpg/save')
const { expNeed } = require('./rpg/formulas')
const D = require('../renderer/rpg-data')

const TICK_MS = 5000
const MAX_STEP_SEC = 15     // 一次最多推進幾秒：電腦睡眠、休眠、改系統時間都不會多算
const SAVE_DELAY_MS = 4000  // 有變化之後多久存檔
const SAVE_EVERY_MS = 60000 // 沒什麼大事也每分鐘存一次（經驗一直在漲）
const PUSH_MIN_MS = 800     // 冒險視窗的畫面最多多久更新一次
const TYPING_WINDOW_MS = 30000 // 打字：最近 30 秒
const TYPING_KEYS = 25         //       至少按了幾下
const TYPING_DISTINCT = 5      //       而且按過幾種不同的鍵（打遊戲一直按 WASD 不算）
const NAP_SEC = 90             // 打輸頭目時桌面上的吉祥物打盹多久
const ACTIVE_IDLE_SEC = 300    // 多久沒碰鍵盤滑鼠算「掛著」（跟去睡覺同一個門檻）

// 冒險視窗可以叫的動作（其他的一律不理）
const ACTIONS = ['equip', 'unequip', 'autoEquip', 'enhance', 'lock', 'salvage', 'salvageCandidates', 'takePending', 'sortBag', 'markSeen',
  'selectLayer', 'challengeBoss', 'rebirth', 'setTalent', 'setSetting', 'startExpedition', 'recallExpedition', 'dispatchAll',
  'tradeIn', 'buyMaterial', 'buyGear', 'buyExp', 'addAp', 'resetAp', 'previewAp']

function createAdventure(hooks) {
  const rpg = new Rpg()
  let started = false
  let timer = null
  let lastTick = Date.now()
  let dirty = false
  let saveTimer = null
  let lastSave = Date.now()
  let advWin = null
  let pushTimer = null
  let lastPush = 0
  let lastActivity = 'idle'
  const keyLog = [] // [{ t, count, distinct }]

  // ---------------------------------------------------------------- 存檔

  function save() {
    clearTimeout(saveTimer)
    saveTimer = null
    if (!dirty && Date.now() - lastSave < SAVE_EVERY_MS) return
    dirty = false
    lastSave = Date.now()
    writeSave(hooks.userData(), rpg.toJSON(), hooks.dev())
  }

  function saveSoon() {
    dirty = true
    if (!saveTimer) saveTimer = setTimeout(save, SAVE_DELAY_MS)
  }

  // ---------------------------------------------------------------- 使用者在做什麼

  function onKeys({ count, distinct }) {
    const now = Date.now()
    keyLog.push({ t: now, count, distinct })
    while (keyLog.length && now - keyLog[0].t > TYPING_WINDOW_MS) keyLog.shift()
  }

  function typingNow() {
    const now = Date.now()
    let n = 0
    let distinct = 0
    for (const k of keyLog) {
      if (now - k.t > TYPING_WINDOW_MS) continue
      n += k.count
      distinct = Math.max(distinct, k.distinct)
    }
    return n >= TYPING_KEYS && distinct >= TYPING_DISTINCT
  }

  /** 'game' 玩遊戲、'typing' 打字、'active' 在用電腦、'idle' 掛著（企劃書的狀態倍率表）。 */
  function activity() {
    const info = hooks.focus() // { state, app, leisure, gpu }
    if (info.state === 1) return 'idle' // 螢幕鎖定
    if (hooks.idleSeconds() >= ACTIVE_IDLE_SEC) return 'idle'
    if (info.state === 3 || (info.gpu > 60 && info.app && !info.leisure)) return 'game'
    if (typingNow()) return 'typing'
    return 'active'
  }

  // ---------------------------------------------------------------- 推進時間

  function tick() {
    const now = Date.now()
    const dt = Math.min(MAX_STEP_SEC, Math.max(0, (now - lastTick) / 1000))
    lastTick = now
    const act = activity()
    const events = rpg.tick(dt, act)
    lastActivity = act
    handle(events)
    if (Date.now() - lastSave >= SAVE_EVERY_MS) {
      dirty = true
      save()
    }
    pushState()
  }

  /** 遊戲裡發生的事：要存檔的存檔，要冒提示的請吉祥物視窗冒，戰鬥送給冒險視窗播。 */
  function handle(events) {
    if (!events || !events.length) return
    saveSoon()
    const fxMin = rpg.state.settings.fxMin
    // 戰鬥先送：冒險視窗收到就開始播，同一批的掉寶泡泡、新狀態會先壓著，等這一場播完才顯示，不會先爆雷
    const battles = events.filter((ev) => ev.type === 'battle')
    for (const ev of battles) sendToAdv('rpg:battle', ev.battle)
    // 桌面上的提示（升級、掉寶、打盹）也等冒險視窗播完這一場再冒
    const last = battles[battles.length - 1]
    const wait = last && advShowing() ? battleShowMs(last.battle) : 0
    const sendFx = (fx) => (wait ? setTimeout(() => hooks.sendFx(fx), wait) : hooks.sendFx(fx))
    for (const ev of events) {
      if (ev.type === 'level') sendFx({ kind: 'level', level: ev.level })
      else if (ev.type === 'loot' && (fxMin === 'all' || ev.rarity >= 1)) sendFx({ kind: 'loot', what: ev.what, rarity: ev.rarity })
      // 夥伴探險回來：桌面上這隻冒寶箱，顏色是帶回來最稀有的收藏品（沒帶回收藏品算普通）
      else if (ev.type === 'exped' && (fxMin === 'all' || ev.rarity >= 1)) sendFx({ kind: 'loot', what: 'treasure', rarity: ev.rarity })
      else if (ev.type === 'rebirth') sendFx({ kind: 'rebirth', count: ev.count })
      else if (ev.type === 'nap' && lastActivity !== 'typing' && lastActivity !== 'game') sendFx({ kind: 'nap', seconds: NAP_SEC })
      // 冒險視窗左上角的吉祥物冒一個「拿到了什麼」的泡泡
      if (ev.type === 'dig' || ev.type === 'loot') sendToAdv('rpg:got', { what: ev.what || 'material', text: ev.text, rarity: ev.rarity || 0 })
      if (ev.type === 'exped') sendToAdv('rpg:got', { what: 'exped', text: ev.text, rarity: ev.rarity || 0 })
      // 達成成就：桌面上冒金色的寶箱，冒險視窗冒泡泡
      if (ev.type === 'achieve') {
        sendFx({ kind: 'loot', what: 'treasure', rarity: 3 })
        sendToAdv('rpg:got', { what: 'achieve', text: ev.text, rarity: 3 })
      }
    }
    pushState(true)
  }

  // ---------------------------------------------------------------- 冒險視窗

  function view() {
    return { ...rpg.view(), activity: lastActivity, activityName: ACTIVITY_NAME[lastActivity], enabled: started, dev: hooks.dev() }
  }

  function sendToAdv(channel, data) {
    if (advWin && !advWin.isDestroyed()) advWin.webContents.send(channel, data)
  }

  /** 冒險視窗開著、沒縮小（看得到戰鬥動畫）。 */
  function advShowing() {
    return !!advWin && !advWin.isDestroyed() && advWin.isVisible() && !advWin.isMinimized()
  }

  /**
   * 冒險視窗播一場戰鬥播到最後一擊大約要多久（毫秒）：遇敵 2.15 秒 + 黑條打開 0.9 秒 + 每一下 0.75 秒，
   * 再加一點讓最後一擊打完。跟 renderer/adventure.js 的 ENC、TURN、REVEAL_AFTER 對應。
   */
  function battleShowMs(b) {
    const turns = Array.isArray(b.turns) ? b.turns.length : 0
    return Math.round((2.15 + 0.9 + Math.max(0, turns - 1) * 0.75 + 0.6) * 1000)
  }

  /** 把畫面要的狀態送給冒險視窗；太頻繁的話合併成一次。 */
  function pushState(soon) {
    if (!advWin || advWin.isDestroyed()) return
    const wait = PUSH_MIN_MS - (Date.now() - lastPush)
    if (wait <= 0) {
      clearTimeout(pushTimer)
      pushTimer = null
      lastPush = Date.now()
      sendToAdv('rpg:state', view())
    } else if (soon && !pushTimer) {
      pushTimer = setTimeout(() => { pushTimer = null; pushState() }, wait)
    }
  }

  // 冒險視窗的標題列：跟設定視窗一樣，明亮／黑暗由頁面告訴我們
  let theme = hooks.initialTheme()
  function applyTitleBar() {
    if (!advWin || advWin.isDestroyed()) return
    const c = hooks.titlebarColors[theme]
    try {
      advWin.setTitleBarOverlay({ color: c.color, symbolColor: advWin.isFocused() ? c.symbolColor : c.inactive, height: hooks.titlebarHeight })
      advWin.setBackgroundColor(c.color)
    } catch (_) { /* 舊版 Windows 不支援就維持原樣 */ }
  }

  /** inactive：開發時的截圖工具用，打開但不搶焦點（使用者可能正在玩遊戲）。 */
  function openWindow({ inactive = false } = {}) {
    if (advWin && !advWin.isDestroyed()) {
      if (advWin.isMinimized()) advWin.restore()
      if (inactive) {
        advWin.showInactive()
        return advWin
      }
      advWin.show()
      advWin.focus()
      return advWin
    }
    const work = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const c = hooks.titlebarColors[theme]
    advWin = new BrowserWindow({
      width: 760,
      height: Math.min(640 + hooks.titlebarHeight, work.height - 40),
      useContentSize: true,
      minWidth: 620,
      minHeight: 480,
      maximizable: true,
      fullscreenable: false,
      title: `${hooks.appLabel} 冒險`,
      icon: hooks.windowIcon(),
      autoHideMenuBar: true,
      backgroundColor: c.color,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: c.color, symbolColor: c.symbolColor, height: hooks.titlebarHeight },
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'adventure-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    advWin.setMenu(null)
    advWin.webContents.on('console-message', (_e, level, message, line, source) => {
      if (level >= 2) console.error(`[adventure] ${source}:${line} ${message}`)
    })
    advWin.loadFile(path.join(__dirname, '..', 'renderer', 'adventure.html'))
    const reveal = () => {
      if (!advWin || advWin.isDestroyed() || advWin.isVisible()) return
      if (inactive) advWin.showInactive()
      else advWin.show()
    }
    advWin.once('ready-to-show', reveal)
    advWin.webContents.once('did-finish-load', () => setTimeout(reveal, 300))
    advWin.on('closed', () => { advWin = null })
    advWin.on('focus', applyTitleBar)
    advWin.on('blur', applyTitleBar)
    return advWin
  }

  function closeWindow() {
    if (advWin && !advWin.isDestroyed()) advWin.close()
  }

  // ---------------------------------------------------------------- 開關

  function start() {
    if (started) return
    started = true
    lastTick = Date.now()
    timer = setInterval(tick, TICK_MS)
    pushState()
  }

  function stop() {
    if (!started) return
    started = false
    clearInterval(timer)
    timer = null
    dirty = true
    save()
    pushState()
  }

  // ---------------------------------------------------------------- IPC

  const fromAdv = (e) => !!advWin && !advWin.isDestroyed() && e.sender === advWin.webContents

  ipcMain.handle('rpg:get', (e) => (fromAdv(e) ? view() : null))
  // 造型包：冒險視窗啟動時拿到載入了哪些造型包（加進自己的清單），圖用到才一張一張要
  ipcMain.handle('rpg:packs', (e) => (fromAdv(e) && hooks.packs ? hooks.packs() : []))
  ipcMain.handle('rpg:set-mascot', (e, id) => {
    if (!fromAdv(e) || typeof id !== 'string' || !hooks.setMascot) return { ok: false }
    const res = hooks.setMascot(id)
    return { ...res, state: view() }
  })
  ipcMain.handle('rpg:sheet', (e, packId, sheetId) => {
    if (!fromAdv(e) || !hooks.sheet || typeof packId !== 'string' || typeof sheetId !== 'string') return null
    return hooks.sheet(packId, sheetId)
  })
  ipcMain.handle('rpg:background', (e, packId, file) => {
    if (!fromAdv(e) || !hooks.background || typeof packId !== 'string' || typeof file !== 'string') return null
    return hooks.background(packId, file)
  })
  ipcMain.handle('rpg:act', (e, name, args) => {
    if (!fromAdv(e) || !ACTIONS.includes(name)) return { ok: false }
    // 預覽加點：只算不改，不用存檔、檢查成就、更新畫面
    if (name === 'previewAp') {
      try {
        return rpg.previewAp(...(Array.isArray(args) ? args : []))
      } catch (err) {
        return { ok: false }
      }
    }
    if (!started && name !== 'setSetting' && name !== 'salvageCandidates') return { ok: false, reason: '冒險模式關著' }
    let res
    try {
      res = rpg[name](...(Array.isArray(args) ? args : []))
    } catch (err) {
      console.error('[rpg] 動作失敗：', name, err)
      return { ok: false }
    }
    // 動作之後馬上看有沒有新達成的成就（例如強化到 +10、兌換點數），不用等下一次 tick；
    // 跟動作本身的事件一起處理，挑戰頭目打贏拿到的成就才會跟著等戰鬥播完
    // 先複製：res.events 可能就是 engine 的 events 陣列，checkAchievements 也會往裡面加
    const events = res && Array.isArray(res.events) ? [...res.events] : []
    if (name !== 'salvageCandidates') {
      events.push(...rpg.checkAchievements())
      saveSoon()
    }
    handle(events)
    pushState()
    return { ...(res || {}), events: undefined, state: view() }
  })
  ipcMain.on('rpg:open-settings', () => hooks.openSettings())
  // 冒險視窗的「測試」分頁（開發版才有，打包後的 exe 一律不理）
  ipcMain.on('rpg:dev', (e, name) => {
    if (!hooks.dev() || !fromAdv(e) || typeof name !== 'string') return
    test(`rpg-${name}`)
  })
  ipcMain.on('rpg:titlebar', (e, t) => {
    if (!fromAdv(e)) return
    theme = t === 'light' ? 'light' : 'dark'
    applyTitleBar()
  })

  // ---------------------------------------------------------------- 測試（開發時才有）

  /**
   * 測試用（開發版才有）：設定視窗的測試分頁、冒險視窗的「測試」分頁、`--dev-test=` 都走這裡。
   * name 像 'rpg-gear-2-acc'：rpg-指令-參數-參數。
   */
  function test(name) {
    if (!started) return
    const [cmd, a, b] = String(name).replace(/^rpg-/, '').split('-')
    const m = rpg.mascot()
    const run = (fn) => {
      rpg.events = []
      fn()
      handle(rpg.events)
    }
    const fastForward = (sec) => {
      const all = []
      for (let t = 0; t < sec; t += 5) all.push(...rpg.tick(5, 'active'))
      // 戰鬥只播最後一場；拿到的東西太多的話泡泡只冒最後幾個
      const isGot = (ev) => ev.type === 'dig' || ev.type === 'loot' || ev.type === 'exped'
      const battles = all.filter((ev) => ev.type === 'battle').slice(-1)
      const got = all.filter(isGot).slice(-6)
      handle(all.filter((ev) => ev.type !== 'battle' && !isGot(ev)).concat(got, battles))
    }
    if (cmd === 'hour') fastForward(3600)
    else if (cmd === 'min10') fastForward(600)
    else if (cmd === 'dig') run(() => rpg.dig())
    else if (cmd === 'exped') {
      // 探險中的全部馬上回來（當作時間到，有長時間的加成、會自動再出發）
      run(() => {
        for (const id of D.MASCOT_ORDER) {
          const e = rpg.state.mascots[id].exped
          if (e && id !== rpg.active) {
            e.left = 0
            rpg.finishExpedition(id, false)
          }
        }
      })
    } else if (cmd === 'dispatch') run(() => rpg.dispatchAll(8))
    else if (cmd === 'treasure') run(() => rpg.dig(a === 'hard' ? { hard: true } : { treasure: Number(a) || 0 }))
    else if (cmd === 'gear') run(() => rpg.dropItem(rpg.makeEnemy(false), false, { rarity: Number(a) || 0, kind: b === 'acc' ? 'acc' : 'excl' }))
    else if (cmd === 'level') run(() => rpg.gainExp(Math.max(1, (m.level < D.LEVEL_CAP ? expNeed(m.level) : 0) - m.exp)))
    else if (cmd === 'cap') {
      // 直接升到等級上限（測轉生）
      m.level = D.LEVEL_CAP
      m.exp = 0
      m.hp = rpg.stats().maxHp
    } else if (cmd === 'unlock') {
      // 這張地圖這一輪的每一層都打開，站到最後一層（測層數多的地圖）
      m.prog.maxLayer = D.MAPS[rpg.region()].length - 1
      m.prog.cycle = m.prog.maxCycle
      m.prog.layer = m.prog.maxLayer
      m.prog.wins = 0
    } else if (cmd === 'book') {
      // 圖鑑每一層收前一半的收藏品（測圖鑑的版面）
      for (const L of D.MAPS[rpg.region()]) for (const tr of L.treasures.slice(0, Math.ceil(L.treasures.length / 2))) rpg.state.collection[tr.id] = 1
    } else if (cmd === 'boss') {
      m.prog.wins = Math.max(m.prog.wins, 30)
      m.prog.cycle = m.prog.maxCycle
      m.prog.layer = m.prog.maxLayer
    } else if (cmd === 'battle') {
      m.encT = 0
      m.restT = 0
      tick()
    } else if (cmd === 'heal') {
      m.restT = 0
      m.hp = rpg.stats().maxHp
    } else if (cmd === 'mats') {
      for (const k of Object.keys(rpg.state.materials)) rpg.state.materials[k] += 100
    } else if (cmd === 'fx') {
      hooks.sendFx({ kind: 'level', level: m.level })
      setTimeout(() => hooks.sendFx({ kind: 'loot', what: 'treasure', rarity: 3 }), 1200)
      setTimeout(() => hooks.sendFx({ kind: 'loot', what: 'gear', rarity: 1 }), 2400)
      setTimeout(() => hooks.sendFx({ kind: 'rebirth', count: Math.max(1, m.rebirths) }), 3600)
    } else if (cmd === 'nap') {
      hooks.sendFx({ kind: 'nap', seconds: 15 })
    } else if (cmd === 'reset') {
      // 開發版的存檔從頭開始（正式版的存檔是另一個檔案，不受影響）
      const id = rpg.active
      rpg.load(null)
      rpg.active = null
      rpg.setActive(id)
    } else {
      return
    }
    saveSoon()
    pushState(true)
  }

  return {
    load() {
      rpg.load(loadSave(hooks.userData(), hooks.dev()))
    },
    start,
    stop,
    /** 設定裡關掉的角色和地圖（hiddenSets 算好的）。 */
    setHidden(h) {
      rpg.setHidden(h)
      pushState(true)
    },
    setMascot(id) {
      // 換上來的那隻正在探險的話會提早回來（有事件要冒提示）
      handle(rpg.setActive(id))
      saveSoon()
      pushState(true)
    },
    onKeys,
    openWindow,
    closeWindow,
    flush() {
      dirty = true
      save()
    },
    test,
    get running() { return started },
    isOpen: () => !!advWin && !advWin.isDestroyed() && advWin.isVisible(),
  }
}

module.exports = { createAdventure }
