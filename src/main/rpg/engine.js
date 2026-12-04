'use strict'

/**
 * 冒險模式的遊戲邏輯（企劃見 docs/rpg.md）。不碰 Electron：主程序每隔幾秒呼叫 tick() 推進時間，
 * 冒險視窗的按鈕呼叫這裡的動作，存檔用 toJSON() / load()。這樣也能直接用 node 跑模擬調數字。
 *
 * 只有「現在桌面上那一隻」（active）在前線打怪；其他閒著的可以派去探險，時間到帶回材料和收藏品
 * （挖寶只在探險裡，前線不挖）。每隻吉祥物的等級、裝備、打到哪一層各自保存，背包、材料、圖鑑大家共用。
 */

const D = require('../../renderer/rpg-data')
const F = require('./formulas')
const { fight, EVA_CAP, CRIT_CAP } = require('./battle')

const SAVE_VERSION = 1
const EXP_PER_MIN = 10
const ACTIVITY_MULT = { idle: 1, active: 1.25, typing: 1.5, game: 1.5 }
const ACTIVITY_NAME = { idle: '掛著', active: '在用電腦', typing: '打字、工作', game: '玩遊戲' }
const EXPED_HOURS = [1, 4, 8]            // 探險可以選多久
const EXPED_BONUS = { 1: 1, 4: 1.1, 8: 1.2 } // 去得越久帶回越多（提早叫回來沒有這個加成）
const EXPED_DIG_MIN = 10                 // 探險時大約每 10 分鐘挖到一次（挖掘速度越高越快）
const EXPED_EXP = 0.25                   // 探險的經驗是前線的幾倍（不乘狀態倍率）
// 探險在最遠那一層挖滿幾次可以探到下一層（只能探到這一輪的最後一層）。5 層的地圖是第 1～4 層 300、600、900、1200 次；
// 層數不一樣的地圖照比例分，一輪總共一樣是 3000 次，越深要越多次
const EXPLORE_TOTAL = 3000
function exploreNeed(region, layer) {
  const n = D.layerCount(region)
  return Math.round((EXPLORE_TOTAL * 2 * (layer + 1)) / ((n - 1) * n))
}
// 兌換：多的收藏品（每種留 1 個給圖鑑）先換成點數，再用點數換材料、裝備、經驗
const TRADE_POINTS = [1, 2, 5, 15]       // 多的收藏品一個換幾點（照稀有度；困難限定的算傳說）
// 價錢照 rpg-sim 算：七隻一直探險，一天大約多出 90 個收藏品、185 點；全部拿去換也不會比自己挖、自己打快太多
const SHOP_MATS = { common: { qty: 10, cost: 3 }, rare: { qty: 1, cost: 10 } } // 一份材料幾個、要幾點
const SHOP_GEAR = [0, 20, 60, 250]       // 換一件裝備要幾點（稀有、史詩、傳說；普通的不能換）
const SHOP_EXP = { cost: 20, part: 0.05 } // 20 點換「升下一級所需經驗」的 5%
const AP_RESET_PER_LEVEL = 10           // 重新設定能力值要花的收藏點數：等級 × 10
const ENCOUNTER_SEC = [180, 300]         // 每 3～5 分鐘遇到一隻敵人
const WINS_FOR_BOSS = 30                 // 同一層打贏幾場頭目才出現
const REST_SEC = 600                     // 打輸頭目要休息多久
const RETREAT_HP = 0.3                   // 打輸一般敵人，體力回到幾成
const AUTO_BOSS_HP = 0.95                // 自動挑戰頭目要體力至少幾成
const REGEN_PER_MIN = 0.01               // 不在休息時每分鐘回幾成體力
const WIN_EXP = 15
const BOSS_EXP = 150
const DROP_CHANCE = 0.25
const TREASURE_CHANCE = 0.15
const REBIRTH_EXP_STEP = 0.2             // 每轉一次經驗多幾成
const REBIRTH_EXP_MAX = 10               // 經驗加成最多算幾轉（10 轉 = 3 倍）
const REBIRTH_STAT = 3                   // 每轉一次攻防體速 +幾 %
const TALENT_PER_REBIRTH = 3
const RESONANCE_MAX = 20
const COLLECT_LUCK = 2                   // 集滿一層，那張地圖的吉祥物幸運 +2
const TRAVEL_BONUS = 0.05                // 兩個飾品來自不同地圖：攻防體速 +5%
const LOG_MAX = 200
const GEAR_WEIGHTS = [70, 23, 6, 1]
const TREASURE_WEIGHTS = [60, 28, 10, 2]
const RARE_MAT_CHANCE = [0, 0.05, 0.15, 0.25, 0.4]
const HARD_CYCLE = 3                     // 第幾輪開始是「困難」（0、1、2 是普通 1～3）
const HARD_TREASURE_CHANCE = 0.06        // 困難以上挖到收藏品時，換成這一層困難限定收藏品的機率
const SLOTS = ['weapon', 'armor', 'acc1', 'acc2']

function freshMascot() {
  return {
    level: 1,
    exp: 0,
    hp: null, // null = 滿的（第一次算數值時補上）
    restT: 0,
    rebirths: 0,
    talents: {},
    ap: null,          // 能力值 { str, dex, int, luk }（加了幾點）；null = 還沒加過（讀存檔時補預設的）
    equip: { weapon: null, armor: null, acc1: null, acc2: null },
    // 打到哪：frontier 是最遠到哪（maxCycle、maxLayer），cycle / layer 是現在待哪一層，wins 是最遠那一層打贏幾場
    prog: { maxCycle: 0, maxLayer: 0, cycle: 0, layer: 0, wins: 0 },
    kills: 0,
    bossKills: 0,
    digs: 0,
    exped: null,     // 探險中：{ cycle, layer, follow, hours, total, left }（秒，只算 app 開著的時間）
    expedLast: null, // 上一趟：{ t, cycle, layer, follow, hours, early, text }
    encT: null,
    bossRetryLevel: 0, // 輸給頭目之後，到這個等級才再自動挑戰
  }
}

function freshState() {
  const mascots = {}
  for (const id of D.MASCOT_ORDER) mascots[id] = freshMascot()
  const materials = {}
  for (const r of D.REGION_ORDER) {
    materials[D.REGIONS[r].materials.common.id] = 0
    materials[D.REGIONS[r].materials.rare.id] = 0
  }
  return {
    version: SAVE_VERSION,
    mascots,
    bag: [],
    pending: [],
    materials,
    collection: {},
    log: [],
    settings: { autoBoss: false, autoSalvage: 'off', sortKey: 'rarity', keepSorted: false, fxMin: 'all', autoExped: true, title: 'auto' },
    nextId: 1,
    minutes: 0,
    bagAlert: false,
    newTreasures: [], // 挖到、還沒在圖鑑看過的收藏品
    points: 0,        // 收藏點數（多的收藏品換來的）
    explore: freshExplore(), // 每張地圖探險自己往下探到哪：{ cycle, layer, digs }
    achievements: {},  // 達成的成就：{ id: 達成的時間 }
    counters: freshCounters(), // 成就要用、別的地方沒記的累計數字
    stash: [],         // 屬於認不得的角色或地圖的裝備（造型包被拿掉）：先收著不顯示，裝回來就放回背包
  }
}

class Rpg {
  constructor({ random = Math.random, now = Date.now } = {}) {
    this.random = random
    this.now = now
    this.state = freshState()
    for (const id of D.MASCOT_ORDER) this.syncAp(id)
    this.active = 'crab'
    this.events = []
    this.lastBattle = null
    // 設定裡關掉的角色、地圖（主程序照設定給，見 setHidden）：不顯示、不能派探險，探險中的先暫停；進度都留著
    this.hidden = new Set()
    this.hiddenRegions = new Set()
  }

  // ---------------------------------------------------------------- 存檔

  /** 讀進存檔；格式不對的欄位用預設值補上，讀不懂整份就從頭開始。 */
  load(raw) {
    const fresh = freshState()
    if (!raw || typeof raw !== 'object') {
      this.state = fresh
      for (const id of D.MASCOT_ORDER) this.syncAp(id)
      return
    }
    const s = { ...fresh, ...raw }
    s.settings = { ...fresh.settings, ...(raw.settings || {}) }
    s.materials = { ...fresh.materials, ...(raw.materials || {}) }
    s.mascots = {}
    for (const id of D.MASCOT_ORDER) {
      const m = (raw.mascots || {})[id] || {}
      const base = freshMascot()
      s.mascots[id] = {
        ...base,
        ...m,
        talents: { ...(m.talents || {}) },
        equip: { ...base.equip, ...(m.equip || {}) },
        prog: { ...base.prog, ...(m.prog || {}) },
        exped: validExped(m.exped, D.MAPS[D.MASCOTS[id].region].length),
      }
      delete s.mascots[id].digP // 舊版前線挖寶的進度，改成探險之後用不到了
      s.mascots[id].ap = validAp(m.ap)
      delete s.mascots[id].points // 開發中的舊格式（乘法的能力點數），用不到了
      delete s.mascots[id].autoPoints
    }
    // 地圖的層數變了（造型包改過層數）：打到哪裡收進這張地圖有的層裡
    for (const id of D.MASCOT_ORDER) {
      const p = s.mascots[id].prog
      const last = D.layerCount(D.MASCOTS[id].region) - 1
      if (p.maxLayer > last) {
        p.maxLayer = last
        p.wins = 0
      }
      if (p.layer > last) p.layer = last
    }
    // 天賦只留這個地區現在有的、每項 0～TALENT_MAX；拿掉的天賦點過的點數退回來重點
    // （2026-12-04 大地的「掘土」換成「利爪」）
    const refunds = []
    for (const id of D.MASCOT_ORDER) {
      const mm = s.mascots[id]
      const have = new Set(D.REGIONS[D.MASCOTS[id].region].talents.map((t) => t.id))
      const talents = {}
      const gone = {}
      for (const [k, v] of Object.entries(mm.talents)) {
        const n = Number.isInteger(v) ? Math.max(0, Math.min(D.TALENT_MAX, v)) : 0
        if (have.has(k)) talents[k] = n
        else if (n > 0) gone[k] = n
      }
      mm.talents = talents
      const back = Object.values(gone).reduce((a, b) => a + b, 0)
      if (back > 0) refunds.push({ id, back, digger: !!gone.digger })
    }
    // 認不得的角色（造型包被拿掉）：原封不動留在存檔裡，不顯示；同一個造型包裝回來就回來
    for (const [id, m] of Object.entries(raw.mascots || {})) {
      if (!D.MASCOTS[id] && m && typeof m === 'object') s.mascots[id] = m
    }
    // 裝備：屬於認不得的角色或地圖的先收進 stash；stash 裡現在認得的放回來（背包滿了就放「還沒收進背包」）
    s.stash = Array.isArray(raw.stash) ? raw.stash.filter(validItem) : []
    s.bag = []
    s.pending = []
    for (const it of Array.isArray(raw.bag) ? raw.bag.filter(validItem) : []) (knownItem(it) ? s.bag : s.stash).push(it)
    for (const it of Array.isArray(raw.pending) ? raw.pending.filter(validItem) : []) (knownItem(it) ? s.pending : s.stash).push(it)
    for (const id of D.MASCOT_ORDER) {
      const eq = s.mascots[id].equip
      for (const slot of SLOTS) {
        const it = eq[slot]
        if (!it) continue
        if (!validItem(it)) eq[slot] = null
        else if (!knownItem(it)) {
          s.stash.push(it)
          eq[slot] = null
        }
      }
    }
    // 放不下（背包和暫存區都滿了）的繼續收著，下次讀檔有空位再放回來
    s.stash = s.stash.filter((it) => {
      if (!knownItem(it)) return true
      if (s.bag.length < D.BAG_SIZE) s.bag.push(it)
      else if (s.pending.length < D.PENDING_SIZE) s.pending.push(it)
      else return true
      return false
    })
    s.collection = raw.collection && typeof raw.collection === 'object' ? { ...raw.collection } : {}
    s.log = Array.isArray(raw.log) ? raw.log.slice(-LOG_MAX) : []
    s.newTreasures = Array.isArray(raw.newTreasures) ? raw.newTreasures.filter((id) => D.TREASURES[id]) : []
    s.points = Number.isInteger(raw.points) && raw.points > 0 ? raw.points : 0
    s.explore = freshExplore()
    // 認不得的地圖探到哪：原封不動留著
    for (const [r, x] of Object.entries(raw.explore || {})) if (!D.REGIONS[r] && x && typeof x === 'object') s.explore[r] = x
    for (const r of D.REGION_ORDER) {
      const x = (raw.explore || {})[r]
      if (x && [x.cycle, x.layer, x.digs].every(Number.isInteger) && x.cycle >= 0 && x.layer >= 0 && x.layer < D.MAPS[r].length && x.digs >= 0) {
        s.explore[r] = { cycle: x.cycle, layer: x.layer, digs: x.digs }
      }
    }
    s.achievements = {}
    for (const a of D.ACHIEVEMENTS) {
      const t = (raw.achievements || {})[a.id]
      if (Number.isFinite(t)) s.achievements[a.id] = t
    }
    s.counters = freshCounters()
    for (const k of Object.keys(s.counters)) {
      const v = (raw.counters || {})[k]
      if (Number.isInteger(v) && v > 0) s.counters[k] = v
    }
    if (s.settings.title !== 'auto' && s.settings.title !== 'none' && !s.achievements[s.settings.title]) s.settings.title = 'auto'
    s.version = SAVE_VERSION
    this.state = s
    // 舊存檔沒有能力點數：照以前的 ★ 數補上預設的分配，數值跟以前差不多
    for (const id of D.MASCOT_ORDER) this.syncAp(id)
    for (const r of refunds) {
      const name = D.MASCOTS[r.id].name
      this.log('rebirth', r.digger
        ? `大地的天賦「掘土」換成「利爪」了，${name}點過的 ${r.back} 點天賦退回來，可以重新點`
        : `${name}有 ${r.back} 點天賦點在已經拿掉的天賦上，退回來了，可以重新點`)
    }
  }

  toJSON() {
    return this.state
  }

  // ---------------------------------------------------------------- 現在是誰

  /** 換角色：正在打的戰鬥直接結束（戰鬥是一次算完的，這裡只是不再播），休息的倒數各自保存。 */
  setActive(id) {
    this.events = []
    if (!D.MASCOTS[id] || id === this.active) {
      this.active = D.MASCOTS[id] ? id : this.active
      return this.events
    }
    this.active = id
    this.lastBattle = null
    const m = this.mascot()
    if (m.encT === null) m.encT = this.encounterDelay()
    // 正在探險的被換到桌面上：提早回來，照已經走的時間帶回東西
    if (m.exped) this.finishExpedition(id, true)
    return this.events
  }

  mascot(id = this.active) {
    return this.state.mascots[id]
  }

  /**
   * 設定裡關掉的角色和地圖（主程序照設定給）：mascots 是要藏的角色（已經包含關掉的地圖的角色），regions 是要藏的地圖。
   * 藏起來的不顯示、不能派探險，探險中的時間先停住；等級、裝備、進度都留著，打開就回來。
   */
  setHidden({ mascots = [], regions = [] } = {}) {
    this.hidden = new Set(mascots.filter((id) => D.MASCOTS[id]))
    this.hiddenRegions = new Set(regions.filter((r) => D.REGIONS[r]))
    return { ok: true }
  }

  isHidden(id) {
    return this.hidden.has(id)
  }

  /** 看得到的角色（照 D.MASCOT_ORDER 的順序）。 */
  visibleMascots() {
    return D.MASCOT_ORDER.filter((id) => !this.hidden.has(id))
  }

  /** 看得到的地圖。 */
  visibleRegions() {
    return D.REGION_ORDER.filter((r) => !this.hiddenRegions.has(r))
  }

  region(id = this.active) {
    return D.MASCOTS[id].region
  }

  // ---------------------------------------------------------------- 數值

  /** 這隻吉祥物現在的完整數值（等級、裝備、天賦、地區共鳴、收集加成都算進去）。 */
  stats(id = this.active) {
    const m = this.mascot(id)
    const st = F.baseStats(m.level, m.ap)
    const pct = { atkP: 0, defP: 0, hpP: 0, spdP: 0 }
    const add = (stat, value) => {
      if (stat in pct) pct[stat] += value
      else st[stat] += value
    }
    const regions = []
    for (const slot of SLOTS) {
      const it = m.equip[slot]
      if (!it) continue
      for (const s of F.itemStats(it)) add(s.stat, s.value)
      if (slot.startsWith('acc')) regions.push(it.region)
    }
    // 天賦
    const reg = D.REGIONS[this.region(id)]
    for (const tal of reg.talents) add(tal.stat, (m.talents[tal.id] || 0) * tal.per)
    // 地區共鳴：同地區的吉祥物轉生次數加起來
    add(reg.resonance, this.resonance(this.region(id)))
    // 轉生：每轉一次攻防體速 +REBIRTH_STAT %
    for (const k of ['atkP', 'defP', 'hpP', 'spdP']) pct[k] += m.rebirths * REBIRTH_STAT
    // 圖鑑：集滿一層，這張地圖的吉祥物幸運 +2
    st.luck += this.completedLayers(this.region(id)) * COLLECT_LUCK
    // 旅行者：兩個飾品來自不同地圖
    const travel = regions.length === 2 && regions[0] !== regions[1]
    const tb = travel ? TRAVEL_BONUS * 100 : 0
    st.atk *= 1 + (pct.atkP + tb) / 100
    st.def *= 1 + (pct.defP + tb) / 100
    st.hp *= 1 + (pct.hpP + tb) / 100
    st.spd *= 1 + (pct.spdP + tb) / 100
    st.crit = Math.min(CRIT_CAP, st.crit)
    st.eva = Math.min(EVA_CAP, st.eva)
    st.travel = travel
    st.maxHp = st.hp
    return st
  }

  resonance(region) {
    const sum = D.REGIONS[region].mascots.reduce((n, id) => n + this.state.mascots[id].rebirths, 0)
    return Math.min(RESONANCE_MAX, sum)
  }

  completedLayers(region) {
    return D.MAPS[region].filter((layer) => layer.treasures.every((tr) => this.state.collection[tr.id] > 0)).length
  }

  talentPoints(id = this.active) {
    const m = this.mascot(id)
    const spent = Object.values(m.talents).reduce((a, b) => a + b, 0)
    return { total: m.rebirths * TALENT_PER_REBIRTH, spent, free: m.rebirths * TALENT_PER_REBIRTH - spent }
  }

  expBonus(id = this.active) {
    return 1 + REBIRTH_EXP_STEP * Math.min(REBIRTH_EXP_MAX, this.mascot(id).rebirths)
  }

  bossReady(id = this.active) {
    const p = this.mascot(id).prog
    return p.cycle === p.maxCycle && p.layer === p.maxLayer && p.wins >= WINS_FOR_BOSS
  }

  // ---------------------------------------------------------------- 時間

  encounterDelay() {
    return ENCOUNTER_SEC[0] + this.random() * (ENCOUNTER_SEC[1] - ENCOUNTER_SEC[0])
  }

  /**
   * 推進 dt 秒。activity：'idle' 掛著、'active' 在用電腦、'typing' 打字、'game' 玩遊戲。
   * 回傳這段時間發生的事（升級、掉寶、戰鬥、打輸頭目……），主程序拿去冒桌面提示、更新冒險視窗。
   */
  tick(dt, activity = 'idle') {
    this.events = []
    if (!(dt > 0)) return this.events
    const id = this.active
    const m = this.mascot()
    const st = this.stats()
    if (m.hp === null || m.hp > st.maxHp) m.hp = st.maxHp
    const mult = ACTIVITY_MULT[activity] || 1
    const minutes = dt / 60
    this.state.minutes += minutes

    // 經驗
    this.gainExp(EXP_PER_MIN * minutes * mult * this.expBonus())

    // 探險：只算 app 開著的時間，不乘狀態倍率（吉祥物不在桌面上）。
    // 桌面上這隻還掛著探險（例如讀進來的存檔）就算提早回來。
    if (m.exped) this.finishExpedition(id, true)
    for (const oid of D.MASCOT_ORDER) {
      const om = this.state.mascots[oid]
      if (oid === id || !om.exped || this.hidden.has(oid)) continue // 藏起來的先停住
      om.exped.left = Math.max(0, om.exped.left - dt)
      if (om.exped.left === 0) this.finishExpedition(oid, false)
    }

    // 體力：休息中照休息的進度回，平常每分鐘回 1%（體力回復越高回越快）
    if (m.restT > 0) {
      m.restT = Math.max(0, m.restT - dt)
      m.hp = Math.min(st.maxHp, m.hp + st.maxHp * dt / REST_SEC)
      if (m.restT === 0) {
        m.hp = st.maxHp
        this.log('rest', `${D.MASCOTS[id].name}睡飽了，體力回滿！`)
        this.emit({ type: 'rested' })
      }
    } else {
      m.hp = Math.min(st.maxHp, m.hp + st.maxHp * REGEN_PER_MIN * (1 + st.regen / 100) * minutes)
    }

    // 遇敵（休息中不打）
    if (m.encT === null) m.encT = this.encounterDelay()
    if (m.restT <= 0) {
      m.encT -= dt
      if (m.encT <= 0) {
        m.encT = this.encounterDelay()
        // 自動挑戰頭目只在體力快滿的時候；輸過的話等升級之後才再自動挑戰，不然一直輸、一直去睡覺
        const fresh = m.hp >= st.maxHp * AUTO_BOSS_HP
        const retry = m.level >= (m.bossRetryLevel || 0)
        this.battle(this.state.settings.autoBoss && this.bossReady() && fresh && retry)
      }
    }
    this.checkAchievements()
    return this.events
  }

  // ---------------------------------------------------------------- 成就

  /** 成就要看的數字（D.ACHIEVEMENTS 的 stat）。 */
  achievementStats() {
    const s = this.state
    const ms = D.MASCOT_ORDER.map((id) => s.mascots[id])
    const sum = (f) => ms.reduce((n, m) => n + f(m), 0)
    const max = (f) => ms.reduce((n, m) => Math.max(n, f(m)), 0)
    const has = (tr) => s.collection[tr.id] > 0
    const book = (r) => D.MAPS[r].reduce((n, L) => n + L.treasures.filter(has).length, 0)
    // 穿著的、背包裡的裝備：舊存檔沒有計數，用現在有的補
    const items = [...s.bag, ...s.pending, ...ms.flatMap((m) => Object.values(m.equip).filter(Boolean))]
    const c = s.counters
    c.legendGear = Math.max(c.legendGear, items.filter((it) => it.rarity === 3).length)
    c.maxPlus = Math.max(c.maxPlus, ...items.map((it) => it.plus || 0))
    return {
      kills: sum((m) => m.kills),
      bossKills: sum((m) => m.bossKills),
      cycle: max((m) => m.prog.maxCycle),
      expeds: c.expeds,
      treasures: Object.keys(s.collection).filter((id) => D.TREASURES[id] && s.collection[id] > 0).length,
      bookSky: book('sky'),
      bookLand: book('land'),
      bookWater: book('water'),
      hard: D.REGION_ORDER.reduce((n, r) => n + D.MAPS[r].filter((L) => L.hard && has(L.hard)).length, 0),
      level: max((m) => (m.rebirths > 0 ? D.LEVEL_CAP : m.level)),
      team20: ms.filter((m) => m.level >= 20 || m.rebirths > 0).length,
      rebirthTotal: sum((m) => m.rebirths),
      rebirthMax: max((m) => m.rebirths),
      legendGear: c.legendGear,
      maxPlus: c.maxPlus,
      pointsEarned: c.pointsEarned,
      hours: Math.floor(s.minutes / 60),
    }
  }

  /** 看有沒有新達成的成就：記下來、送點數、記紀錄、冒提示。回傳這次新達成的事件。 */
  checkAchievements() {
    const st = this.achievementStats()
    const got = []
    for (const a of D.ACHIEVEMENTS) {
      if (this.state.achievements[a.id] || !(st[a.stat] >= a.goal)) continue
      this.state.achievements[a.id] = this.now()
      this.state.points += a.points
      this.log('achieve', `達成成就「${a.title}」（${a.desc}）！得到稱號和收藏點數 ${a.points} 點`, { rarity: 3 })
      const ev = { type: 'achieve', id: a.id, text: `成就「${a.title}」` }
      this.emit(ev)
      got.push(ev)
    }
    return got
  }

  emit(ev) {
    this.events.push(ev)
  }

  log(kind, text, extra) {
    this.state.log.push({ t: this.now(), kind, text, ...(extra || {}) })
    if (this.state.log.length > LOG_MAX) this.state.log.splice(0, this.state.log.length - LOG_MAX)
  }

  /** 加經驗。id 不是桌面上這隻（探險回來）的話只記紀錄，桌面上不冒升級的星星。 */
  gainExp(amount, id = this.active) {
    const m = this.mascot(id)
    if (m.level >= D.LEVEL_CAP) {
      m.exp = 0
      return
    }
    m.exp += amount
    while (m.level < D.LEVEL_CAP && m.exp >= F.expNeed(m.level)) {
      m.exp -= F.expNeed(m.level)
      m.level++
      this.syncAp(id)
      const st = this.stats(id)
      m.hp = st.maxHp // 升級時體力回滿
      this.log('level', `${D.MASCOTS[id].name}升到 Lv.${m.level} 了！`)
      if (id === this.active) this.emit({ type: 'level', level: m.level })
      if (m.level >= D.LEVEL_CAP) {
        m.exp = 0
        this.log('level', `${D.MASCOTS[id].name}到等級上限了，可以轉生！`)
      }
    }
  }

  // ---------------------------------------------------------------- 挖寶

  weighted(weights, luck, minRarity = 0, legendBoost = 1) {
    const w = weights.map((v, i) => (i < minRarity ? 0 : i === 0 ? v : v * (1 + luck / 100) * (i === 3 ? legendBoost : 1)))
    const sum = w.reduce((a, b) => a + b, 0)
    let r = this.random() * sum
    for (let i = 0; i < w.length; i++) {
      r -= w[i]
      if (r < 0) return i
    }
    return w.length - 1
  }

  /**
   * 挖一次（探險時一趟會挖很多次）。
   *   id：誰在挖（用牠的地圖、幸運），where：在哪一層 { cycle, layer }，沒給就用牠現在待的那一層
   *   acc：探險用，把挖到的東西加總進去，不一次一次記紀錄（收藏品只單獨記圖鑑新的、傳說的）
   *   force：測試用，force.treasure 一定挖到這個稀有度的收藏品，force.hard 一定挖到這一層的困難限定收藏品
   */
  dig(force = {}, id = this.active, where = null, acc = null) {
    const m = this.mascot(id)
    const st = this.stats(id)
    const region = this.region(id)
    const reg = D.REGIONS[region]
    const { cycle, layer } = where || m.prog
    m.digs++
    const mats = acc ? acc.mats : {}
    const qty = 1 + Math.floor(this.random() * 2) + Math.floor(cycle / 2)
    this.state.materials[reg.materials.common.id] += qty
    mats[reg.materials.common.id] = (mats[reg.materials.common.id] || 0) + qty
    if (this.random() < Math.min(0.9, RARE_MAT_CHANCE[layer] + 0.1 * cycle)) {
      this.state.materials[reg.materials.rare.id] += 1
      mats[reg.materials.rare.id] = (mats[reg.materials.rare.id] || 0) + 1
    }
    if (!acc) {
      const text = matsText(mats)
      this.log('dig', `${reg.verb} ${text}`)
      this.emit({ type: 'dig', text })
    }
    const forced = Number.isInteger(force.treasure) || !!force.hard
    if (forced || this.random() < TREASURE_CHANCE * (1 + st.luck / 100)) {
      const L = D.MAPS[region][layer]
      // 困難以上的輪次，偶爾挖到這一層的困難限定收藏品（算傳說）
      const hard = !!L.hard && (force.hard || (!forced && cycle >= HARD_CYCLE && this.random() < HARD_TREASURE_CHANCE))
      let rarity = Number.isInteger(force.treasure) ? Math.max(0, Math.min(3, force.treasure)) : this.weighted(TREASURE_WEIGHTS, st.luck)
      if (hard) rarity = 3
      const tr = hard ? L.hard : this.pickTreasure(L, rarity)
      if (!hard) rarity = tr.rarity
      const first = !this.state.collection[tr.id]
      this.state.collection[tr.id] = (this.state.collection[tr.id] || 0) + 1
      if (!this.state.newTreasures.includes(tr.id)) this.state.newTreasures.push(tr.id)
      if (!acc || first || rarity >= 3) {
        this.log('treasure', `${acc ? D.MASCOTS[id].name : ''}${reg.verb}${hard ? '困難限定的' : ''}收藏品「${tr.name}」${first ? '，圖鑑新增一種！' : ''}`, { rarity, ref: tr.id })
      }
      if (acc) acc.treasures.push({ id: tr.id, rarity, first })
      else this.emit({ type: 'loot', what: 'treasure', rarity, first, id: tr.id, text: `收藏品「${tr.name}」` })
    }
  }

  /**
   * 這一層挖到哪個收藏品：抽到的稀有度有的話從裡面挑一個；這一層沒有這個稀有度，就往下找最接近的，再沒有才往上找。
   * 原本的地圖每層剛好普通、稀有、史詩、傳說各一個，所以就是那一個（也不會多用到亂數）。
   */
  pickTreasure(L, rarity) {
    const order = [rarity]
    for (let r = rarity - 1; r >= 0; r--) order.push(r)
    for (let r = rarity + 1; r <= 3; r++) order.push(r)
    for (const r of order) {
      const list = L.treasures.filter((t) => t.rarity === r)
      if (list.length) return list.length === 1 ? list[0] : list[Math.floor(this.random() * list.length)]
    }
    return L.treasures[0]
  }

  // ---------------------------------------------------------------- 探險

  /** 這張地圖最遠到過哪一層：同地圖的吉祥物裡打得最遠的那一隻。探險可以去這裡以內的任何一層。 */
  regionFrontier(region) {
    const best = this.battleFrontier(region)
    // 探險自己往下探到的層：只在同一個輪次裡有用（前線進到下一輪之後，舊的探索進度就過時了）
    const x = this.state.explore[region]
    if (x.cycle === best.cycle && x.layer > best.layer) return { cycle: x.cycle, layer: x.layer }
    return best
  }

  /** 同地圖的吉祥物在前線打得最遠的那一層。 */
  battleFrontier(region) {
    let best = { cycle: 0, layer: 0 }
    for (const id of D.REGIONS[region].mascots) {
      const p = this.state.mascots[id].prog
      if (p.maxCycle > best.cycle || (p.maxCycle === best.cycle && p.maxLayer > best.layer)) best = { cycle: p.maxCycle, layer: p.maxLayer }
    }
    return best
  }

  /**
   * 探險往下探的進度：在最遠那一層挖了幾次、挖到幾次可以探到下一層（need 是 null 表示這一輪已經探到底，要進下一輪得靠前線打頭目）。
   */
  exploreProgress(region) {
    const f = this.regionFrontier(region)
    const x = this.state.explore[region]
    const digs = x.cycle === f.cycle && x.layer === f.layer ? x.digs : 0
    const need = f.layer < D.MAPS[region].length - 1 ? exploreNeed(region, f.layer) : null
    return { cycle: f.cycle, layer: f.layer, digs, need }
  }

  /** 探險在最遠那一層挖了 n 次：算進往下探的進度，夠了就探到下一層。回傳探到的新層（沒有就 null）。 */
  addExplore(region, cycle, layer, n) {
    const p = this.exploreProgress(region)
    if (p.need === null || cycle !== p.cycle || layer !== p.layer || n <= 0) return null
    const digs = p.digs + n
    if (digs < p.need) {
      this.state.explore[region] = { cycle, layer, digs }
      return null
    }
    this.state.explore[region] = { cycle, layer: layer + 1, digs: 0 }
    return layer + 1
  }

  canGo(region, cycle, layer) {
    const f = this.regionFrontier(region)
    if (!Number.isInteger(cycle) || !Number.isInteger(layer) || cycle < 0 || layer < 0 || layer >= D.MAPS[region].length) return false
    return cycle < f.cycle || (cycle === f.cycle && layer <= f.layer)
  }

  /** 照現在的數值，去 hours 小時大約挖幾次、拿多少經驗（冒險視窗顯示用）。 */
  expedEstimate(id, hours) {
    const min = hours * 60
    return {
      digs: (min / EXPED_DIG_MIN) * (1 + this.stats(id).dig / 100) * (EXPED_BONUS[hours] || 1),
      exp: EXPED_EXP * EXP_PER_MIN * min * this.expBonus(id),
    }
  }

  /**
   * 派一隻閒著的吉祥物去探險。cycle / layer 沒給（null）就去這張地圖最遠的那一層，
   * 而且之後自動再出發時跟著前線走（follow）；指定了哪一層就一直去那一層。
   */
  startExpedition(id, hours, cycle = null, layer = null) {
    if (!D.MASCOT_ORDER.includes(id) || this.hidden.has(id)) return { ok: false }
    const m = this.state.mascots[id]
    if (id === this.active) return { ok: false, reason: `${D.MASCOTS[id].name}正在桌面上冒險，換別隻再派牠去` }
    if (m.exped) return { ok: false, reason: `${D.MASCOTS[id].name}已經在探險了` }
    if (!EXPED_HOURS.includes(hours)) return { ok: false }
    const region = this.region(id)
    const follow = cycle === null || cycle === undefined
    if (follow) ({ cycle, layer } = this.regionFrontier(region))
    if (!this.canGo(region, cycle, layer)) return { ok: false, reason: '這一層還沒有夥伴去過' }
    m.exped = { cycle, layer, follow, hours, total: hours * 3600, left: hours * 3600 }
    return { ok: true }
  }

  /** 閒著的全部派出去：去上一趟的地方（沒去過、或上一趟是跟著前線的，就去最遠的那一層），hours 沒給就跟上一趟一樣（沒有就 8 小時）。 */
  dispatchAll(hours) {
    let n = 0
    for (const id of D.MASCOT_ORDER) {
      const m = this.state.mascots[id]
      if (id === this.active || m.exped || this.hidden.has(id)) continue
      const last = m.expedLast
      const h = EXPED_HOURS.includes(hours) ? hours : last && EXPED_HOURS.includes(last.hours) ? last.hours : 8
      const fixed = last && !last.follow && this.canGo(this.region(id), last.cycle, last.layer)
      if (this.startExpedition(id, h, fixed ? last.cycle : null, fixed ? last.layer : null).ok) n++
    }
    return { ok: n > 0, count: n, reason: n ? undefined : '沒有閒著的夥伴可以派' }
  }

  /** 提早叫回來：照已經走的時間帶回東西，沒有長時間的加成。 */
  recallExpedition(id) {
    this.events = []
    if (!D.MASCOT_ORDER.includes(id) || this.hidden.has(id) || !this.state.mascots[id].exped) return { ok: false }
    this.finishExpedition(id, true)
    return { ok: true, events: this.events }
  }

  /** 探險結束（時間到、提早叫回來、被換到桌面上）：算這一趟挖了幾次、拿多少經驗，記一筆紀錄。 */
  finishExpedition(id, early) {
    const m = this.state.mascots[id]
    const e = m.exped
    if (!e) return
    m.exped = null
    this.state.counters.expeds++
    const L = D.MAPS[this.region(id)][e.layer]
    const name = D.MASCOTS[id].name
    const elapsedMin = (e.total - e.left) / 60
    const x = (elapsedMin / EXPED_DIG_MIN) * (1 + this.stats(id).dig / 100) * (early ? 1 : EXPED_BONUS[e.hours] || 1)
    const n = Math.floor(x) + (this.random() < x % 1 ? 1 : 0)
    const acc = { mats: {}, treasures: [] }
    for (let i = 0; i < n; i++) this.dig({}, id, { cycle: e.cycle, layer: e.layer }, acc)
    const exp = EXPED_EXP * EXP_PER_MIN * elapsedMin * this.expBonus(id)
    this.gainExp(exp, id)
    const region = this.region(id)
    const deeper = this.addExplore(region, e.cycle, e.layer, n)

    const fresh = acc.treasures.filter((t) => t.first).length
    const treasures = acc.treasures.length ? `收藏品 ${acc.treasures.length} 個${fresh ? `（圖鑑新的 ${fresh} 種）` : ''}` : ''
    const parts = [matsText(acc.mats), treasures, exp >= 1 ? `經驗 +${Math.round(exp)}` : ''].filter(Boolean)
    const where = `${D.cycleName(e.cycle)}・第 ${e.layer + 1} 層「${L.name}」`
    const how = early ? `提早回來（走了 ${fmtDuration(elapsedMin)}）` : `回來了（${e.hours} 小時）`
    const text = `${name}從${where}探險${how}：${parts.join('、') || '這次什麼都沒帶回來'}`
    const best = acc.treasures.reduce((r, t) => Math.max(r, t.rarity), -1)
    m.expedLast = { t: this.now(), cycle: e.cycle, layer: e.layer, follow: !!e.follow, hours: e.hours, early: !!early, text }
    this.log('exped', text, best >= 0 ? { rarity: best } : undefined)
    if (deeper !== null) {
      const next = D.MAPS[region][deeper]
      this.log('exped', `${name}探路探到${D.cycleName(e.cycle)}・第 ${deeper + 1} 層「${next.name}」了！${D.REGIONS[region].name}的夥伴之後可以去這一層探險`, { rarity: 2 })
    }
    this.emit({ type: 'exped', mascot: id, rarity: Math.max(0, best), treasure: best >= 0, text: `${name}探險回來了${deeper !== null ? `，探到第 ${deeper + 1} 層` : acc.treasures.length ? `，帶回 ${acc.treasures.length} 個收藏品` : ''}` })
    // 時間到自然回來的，照設定自動再出發（同樣的時間；跟著前線的去現在最遠的那一層，指定的去同一層）
    if (!early && id !== this.active && this.state.settings.autoExped) {
      this.startExpedition(id, e.hours, e.follow ? null : e.cycle, e.follow ? null : e.layer)
    }
  }

  // ---------------------------------------------------------------- 兌換

  /** 多的收藏品（每種留 1 個，圖鑑才不會變暗）有幾個、可以換幾點。 */
  tradeInPreview() {
    let count = 0
    let points = 0
    for (const [id, n] of Object.entries(this.state.collection)) {
      const tr = D.TREASURES[id]
      if (!tr || !Number.isFinite(n) || !(n > 1)) continue
      const extra = Math.floor(n) - 1
      count += extra
      points += extra * TRADE_POINTS[tr.rarity]
    }
    return { count, points }
  }

  /** 多的收藏品全部換成點數。 */
  tradeIn() {
    const p = this.tradeInPreview()
    if (!p.count) return { ok: false, reason: '沒有多的收藏品可以換' }
    for (const [id, n] of Object.entries(this.state.collection)) {
      if (D.TREASURES[id] && Number.isFinite(n) && n > 1) this.state.collection[id] = 1
    }
    this.state.points += p.points
    this.state.counters.pointsEarned += p.points
    this.log('trade', `多的收藏品 ${p.count} 個換成 ${p.points} 點`)
    return { ok: true, ...p }
  }

  /** 花點數；不夠就回傳失敗的原因。 */
  spendPoints(cost) {
    if (this.state.points < cost) return `點數不夠（要 ${cost} 點）`
    this.state.points -= cost
    return null
  }

  /** 換材料：region 哪張地圖的、kind 'common' | 'rare'，times 換幾份（1 或 10）。 */
  buyMaterial(region, kind, times = 1) {
    if (!D.REGION_ORDER.includes(region) || !SHOP_MATS[kind] || ![1, 10].includes(times)) return { ok: false }
    const def = SHOP_MATS[kind]
    const err = this.spendPoints(def.cost * times)
    if (err) return { ok: false, reason: err }
    const mat = D.REGIONS[region].materials[kind]
    this.state.materials[mat.id] += def.qty * times
    this.log('trade', `用 ${def.cost * times} 點換到 ${mat.name} ×${def.qty * times}`)
    return { ok: true }
  }

  /** 換裝備會是哪一層、多強：那隻吉祥物的地圖最遠那一層，跟那一層最強的小怪掉的一樣。 */
  shopGearLevel(owner) {
    const f = this.regionFrontier(D.MASCOTS[owner].region)
    return { ...f, power: F.displayLevel(D.layerLevels(D.MASCOTS[owner].region, f.layer)[1], f.cycle) }
  }

  /** 換一件裝備：owner 給誰（飾品就是那隻的地圖的飾品）、slot 'weapon' | 'armor' | 'acc'、rarity 1～3。直接放進背包，不會被自動分解。 */
  buyGear(owner, slot, rarity) {
    this.events = []
    if (!D.MASCOT_ORDER.includes(owner) || !['weapon', 'armor', 'acc'].includes(slot) || ![1, 2, 3].includes(rarity)) return { ok: false }
    if (this.state.bag.length >= D.BAG_SIZE) return { ok: false, reason: '背包滿了，先清一清再換' }
    const err = this.spendPoints(SHOP_GEAR[rarity])
    if (err) return { ok: false, reason: err }
    const g = this.shopGearLevel(owner)
    const item = F.makeItem({
      id: this.state.nextId++,
      kind: slot,
      owner: slot === 'acc' ? null : owner,
      region: D.MASCOTS[owner].region,
      layer: g.layer,
      cycle: g.cycle,
      power: g.power,
      rarity,
      random: this.random,
      time: this.now(),
    })
    this.state.bag.push(item)
    if (rarity === 3) this.state.counters.legendGear++
    if (this.state.settings.keepSorted) this.sortBag()
    this.log('gear', `用 ${SHOP_GEAR[rarity]} 點換到 ${item.name}（${D.RARITIES[rarity].name}）`, { rarity, item: item.id })
    this.emit({ type: 'loot', what: 'gear', rarity, text: item.name })
    return { ok: true, item: item.id, events: this.events }
  }

  /** 換經驗：給 id 這隻「升下一級所需經驗」的一部分（SHOP_EXP.part）。 */
  buyExp(id) {
    this.events = []
    if (!D.MASCOT_ORDER.includes(id)) return { ok: false }
    const m = this.state.mascots[id]
    if (m.level >= D.LEVEL_CAP) return { ok: false, reason: '已經到等級上限了' }
    const err = this.spendPoints(SHOP_EXP.cost)
    if (err) return { ok: false, reason: err }
    const amount = Math.max(1, Math.round(F.expNeed(m.level) * SHOP_EXP.part))
    this.log('trade', `用 ${SHOP_EXP.cost} 點換 ${D.MASCOTS[id].name}經驗 +${amount.toLocaleString()}`)
    this.gainExp(amount, id)
    return { ok: true, events: this.events }
  }

  // ---------------------------------------------------------------- 戰鬥

  /** 現在待的這一層的敵人。 */
  makeEnemy(boss) {
    const m = this.mascot()
    const { cycle, layer } = m.prog
    const L = D.MAPS[this.region()][layer]
    const [lo, hi] = D.layerLevels(this.region(), layer)
    const def = boss ? L.boss : L.enemies[Math.floor(this.random() * L.enemies.length)]
    const level = boss ? hi + 1 : lo + Math.floor(this.random() * (hi - lo + 1))
    return { id: def.id, name: def.name, boss: !!boss, level, cycle, layer, shown: F.displayLevel(level, cycle), ...F.enemyStats(level, cycle, boss) }
  }

  /** 手動挑戰頭目（冒險視窗的按鈕）。 */
  challengeBoss() {
    this.events = []
    const m = this.mascot()
    if (!this.bossReady() || m.restT > 0) return { ok: false, events: this.events }
    m.encT = this.encounterDelay()
    this.battle(true)
    return { ok: true, events: this.events }
  }

  battle(boss) {
    const id = this.active
    const m = this.mascot()
    const st = this.stats()
    const enemy = this.makeEnemy(boss)
    const me = { ...st, hp: m.hp }
    const res = fight(me, enemy, this.random)
    const name = D.MASCOTS[id].name
    const record = {
      t: this.now(),
      mascot: id,
      enemy: { id: enemy.id, name: enemy.name, boss: enemy.boss, level: enemy.shown, maxHp: Math.round(enemy.maxHp) },
      me: { maxHp: Math.round(st.maxHp), hp: Math.round(m.hp) },
      turns: res.turns,
      result: res.result,
      rewards: [],
    }
    m.hp = res.hpA
    if (res.result === 'win') {
      m.kills++
      const exp = (boss ? BOSS_EXP : WIN_EXP) * this.expBonus()
      this.gainExp(exp)
      record.rewards.push(`經驗 +${Math.round(exp)}`)
      const p = m.prog
      const atFrontier = p.cycle === p.maxCycle && p.layer === p.maxLayer
      if (boss) {
        m.bossKills++
        this.log('boss', `打倒頭目「${enemy.name}」！`, { rarity: 2, ref: enemy.id })
        this.advanceFrontier()
      } else if (atFrontier) {
        p.wins++
        if (p.wins === WINS_FOR_BOSS) this.log('boss', `這一層的頭目「${D.MAPS[this.region()][p.layer].boss.name}」出現了！`, { ref: D.MAPS[this.region()][p.layer].boss.id })
      }
      if (boss || this.random() < DROP_CHANCE) {
        const item = this.dropItem(enemy, boss)
        record.rewards.push(`${item.name}（${D.RARITIES[item.rarity].name}）`)
      }
      this.log('battle', `打贏了 ${enemy.name}（Lv.${enemy.shown}）`, { ref: enemy.id })
    } else if (res.result === 'lose') {
      if (boss) {
        m.hp = 0
        m.restT = REST_SEC
        m.bossRetryLevel = m.level + 1
        this.log('battle', `輸給頭目「${enemy.name}」…${name}累到去睡覺了，休息 10 分鐘`, { ref: enemy.id })
        this.emit({ type: 'nap' })
      } else {
        m.hp = st.maxHp * RETREAT_HP
        this.log('battle', `打不過 ${enemy.name}（Lv.${enemy.shown}），先撤退`, { ref: enemy.id })
      }
    } else {
      this.log('battle', `跟 ${enemy.name}（Lv.${enemy.shown}）打成平手`, { ref: enemy.id })
    }
    this.lastBattle = record
    this.emit({ type: 'battle', battle: record })
    return record
  }

  advanceFrontier() {
    const p = this.mascot().prog
    if (p.cycle !== p.maxCycle || p.layer !== p.maxLayer) return
    p.wins = 0
    if (p.maxLayer < D.MAPS[this.region()].length - 1) {
      p.maxLayer++
    } else {
      p.maxCycle++
      p.maxLayer = 0
      this.log('boss', `${D.REGIONS[this.region()].name}進入下一輪：${D.cycleName(p.maxCycle)}！`, { rarity: 3 })
    }
    p.cycle = p.maxCycle
    p.layer = p.maxLayer
    this.emit({ type: 'advance' })
  }

  // ---------------------------------------------------------------- 掉寶與背包

  /** 打贏掉一件裝備。force：測試用，指定稀有度（rarity）、專屬還是飾品（kind：'excl' | 'acc'）。 */
  dropItem(enemy, boss, force = {}) {
    const st = this.stats()
    const exclusive = force.kind ? force.kind === 'excl' : this.random() < 0.5
    const legendBoost = enemy.cycle >= 3 ? 2 : 1
    const rarity = Number.isInteger(force.rarity) ? Math.max(0, Math.min(3, force.rarity)) : this.weighted(GEAR_WEIGHTS, st.luck, boss ? 1 : 0, legendBoost)
    const item = F.makeItem({
      id: this.state.nextId++,
      kind: exclusive ? (this.random() < 0.5 ? 'weapon' : 'armor') : 'acc',
      owner: exclusive ? this.active : null,
      region: this.region(),
      layer: enemy.layer,
      cycle: enemy.cycle,
      power: enemy.shown,
      rarity,
      random: this.random,
      time: this.now(),
    })
    this.receive(item)
    if (item.rarity === 3) this.state.counters.legendGear++
    this.emit({ type: 'loot', what: 'gear', rarity, text: item.name })
    return item
  }

  /** 新拿到的裝備放進背包；自動分解、背包滿了的處理都在這裡。 */
  receive(item) {
    const s = this.state
    const auto = s.settings.autoSalvage
    if ((auto === 'common' && item.rarity === 0) || (auto === 'rare' && item.rarity <= 1)) {
      const y = this.addYield(item)
      this.log('salvage', `${item.name}（${D.RARITIES[item.rarity].name}）自動分解成 ${y}`)
      return
    }
    if (s.bag.length < D.BAG_SIZE) {
      s.bag.push(item)
      this.log('gear', `得到 ${item.name}（${D.RARITIES[item.rarity].name}）`, { rarity: item.rarity, item: item.id })
      if (s.settings.keepSorted) this.sortBag()
      return
    }
    s.bagAlert = true
    if (item.rarity >= 2 && s.pending.length < D.PENDING_SIZE) {
      s.pending.push(item)
      this.log('gear', `背包滿了，${item.name}（${D.RARITIES[item.rarity].name}）先放進暫存區`, { rarity: item.rarity, item: item.id })
      return
    }
    const y = this.addYield(item)
    this.log('salvage', `背包滿了，${item.name} 分解成 ${y}`)
  }

  addYield(item) {
    const y = F.salvageYield(item)
    const mats = D.REGIONS[item.region].materials
    this.state.materials[mats.common.id] += y.common
    this.state.materials[mats.rare.id] += y.rare
    return y.rare ? `${mats.common.name} ×${y.common}、${mats.rare.name} ×${y.rare}` : `${mats.common.name} ×${y.common}`
  }

  /** 找一件裝備：在背包、暫存區，還是穿在誰身上。 */
  findItem(itemId) {
    const s = this.state
    let i = s.bag.findIndex((x) => x.id === itemId)
    if (i >= 0) return { item: s.bag[i], where: 'bag', index: i }
    i = s.pending.findIndex((x) => x.id === itemId)
    if (i >= 0) return { item: s.pending[i], where: 'pending', index: i }
    for (const id of D.MASCOT_ORDER) {
      for (const slot of SLOTS) {
        const it = s.mascots[id].equip[slot]
        if (it && it.id === itemId) return { item: it, where: 'equip', mascot: id, slot }
      }
    }
    return null
  }

  removeFrom(found) {
    if (found.where === 'bag') this.state.bag.splice(found.index, 1)
    else if (found.where === 'pending') this.state.pending.splice(found.index, 1)
    else if (found.where === 'equip') this.state.mascots[found.mascot].equip[found.slot] = null
  }

  /** 穿到現在這隻身上。飾品可以指定第幾格（acc1 / acc2），沒指定就放空的那格。 */
  equip(itemId, slot) {
    const found = this.findItem(itemId)
    if (!found || found.where === 'equip') return { ok: false, reason: '找不到這件裝備' }
    const item = found.item
    const m = this.mascot()
    if (item.kind !== 'acc' && item.owner !== this.active) return { ok: false, reason: `這是${D.MASCOTS[item.owner].name}的專屬裝備` }
    let target = item.kind
    if (item.kind === 'acc') target = slot === 'acc1' || slot === 'acc2' ? slot : !m.equip.acc1 ? 'acc1' : !m.equip.acc2 ? 'acc2' : 'acc1'
    const old = m.equip[target]
    this.removeFrom(found)
    if (old) {
      if (found.where === 'pending' && this.state.bag.length >= D.BAG_SIZE) this.state.pending.push(old)
      else this.state.bag.push(old)
    }
    item.isNew = false
    m.equip[target] = item
    this.clampHp()
    return { ok: true }
  }

  /**
   * 一鍵換上最強的：專屬兩格挑最強的，飾品挑最強的兩個；
   * 兩個飾品同一張地圖、而另一張地圖有差不多強的（九成以上），就換成它拿「旅行者」加成。
   */
  autoEquip() {
    const m = this.mascot()
    const pool = () => [...this.state.bag, ...this.state.pending]
    let changed = 0
    for (const kind of ['weapon', 'armor']) {
      const best = pool().filter((x) => x.kind === kind && x.owner === this.active).sort((a, b) => F.itemScore(b) - F.itemScore(a))[0]
      if (best && (!m.equip[kind] || F.itemScore(best) > F.itemScore(m.equip[kind]))) {
        this.equip(best.id)
        changed++
      }
    }
    const accs = [...pool().filter((x) => x.kind === 'acc'), m.equip.acc1, m.equip.acc2].filter(Boolean).sort((a, b) => F.itemScore(b) - F.itemScore(a))
    let pick = accs.slice(0, 2)
    if (pick.length === 2 && pick[0].region === pick[1].region) {
      const other = accs.find((x) => x.region !== pick[0].region)
      if (other && F.itemScore(other) >= F.itemScore(pick[1]) * 0.9) pick = [pick[0], other]
    }
    const wornIds = [m.equip.acc1, m.equip.acc2].filter(Boolean).map((x) => x.id)
    for (const it of pick) {
      if (wornIds.includes(it.id)) continue
      // 換掉沒被選中的那一格
      const slot = !m.equip.acc1 || !pick.some((p) => p.id === m.equip.acc1.id) ? 'acc1' : 'acc2'
      this.equip(it.id, slot)
      changed++
    }
    return { ok: true, changed }
  }

  unequip(slot) {
    const m = this.mascot()
    const it = m.equip[slot]
    if (!it) return { ok: false }
    if (this.state.bag.length >= D.BAG_SIZE) return { ok: false, reason: '背包滿了' }
    m.equip[slot] = null
    this.state.bag.push(it)
    this.clampHp()
    return { ok: true }
  }

  clampHp() {
    const m = this.mascot()
    const max = this.stats().maxHp
    if (m.hp === null || m.hp > max) m.hp = max
  }

  enhance(itemId) {
    const found = this.findItem(itemId)
    if (!found) return { ok: false, reason: '找不到這件裝備' }
    const item = found.item
    const cost = F.enhanceCost(item)
    if (!cost) return { ok: false, reason: '已經強化到 +10 了' }
    const mats = D.REGIONS[item.region].materials
    const have = this.state.materials
    if (have[mats.common.id] < cost.common || have[mats.rare.id] < cost.rare) return { ok: false, reason: '材料不夠' }
    have[mats.common.id] -= cost.common
    have[mats.rare.id] -= cost.rare
    item.plus++
    this.state.counters.maxPlus = Math.max(this.state.counters.maxPlus, item.plus)
    this.log('gear', `${item.name} 強化到 +${item.plus}`, { rarity: item.rarity, item: item.id })
    return { ok: true }
  }

  lock(itemId, locked) {
    const found = this.findItem(itemId)
    if (!found) return { ok: false }
    found.item.locked = !!locked
    return { ok: true }
  }

  /** 一鍵分解的候選：穿著中、上鎖的不會選到。 */
  salvageCandidates(filter = {}) {
    const max = Number.isInteger(filter.maxRarity) ? filter.maxRarity : 0
    const region = this.region()
    const out = []
    for (const it of [...this.state.bag, ...this.state.pending]) {
      if (it.locked || it.rarity > max) continue
      if (filter.otherRegion && it.region === region) continue
      if (filter.weaker && !this.weakerThanWorn(it)) continue
      out.push(it)
    }
    const total = {}
    for (const it of out) {
      const y = F.salvageYield(it)
      const mats = D.REGIONS[it.region].materials
      total[mats.common.id] = (total[mats.common.id] || 0) + y.common
      if (y.rare) total[mats.rare.id] = (total[mats.rare.id] || 0) + y.rare
    }
    return { ids: out.map((x) => x.id), total }
  }

  /** 比穿在身上的弱：專屬裝備跟那隻吉祥物同一格比，飾品跟現在這隻比較弱的那個飾品比。 */
  weakerThanWorn(item) {
    if (item.kind === 'acc') {
      const eq = this.mascot().equip
      if (!eq.acc1 || !eq.acc2) return false
      return F.itemScore(item) < Math.min(F.itemScore(eq.acc1), F.itemScore(eq.acc2))
    }
    const worn = this.state.mascots[item.owner].equip[item.kind]
    return !!worn && F.itemScore(item) < F.itemScore(worn)
  }

  salvage(ids) {
    const set = new Set(ids)
    let n = 0
    const before = { ...this.state.materials }
    for (const list of [this.state.bag, this.state.pending]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i]
        if (!set.has(it.id) || it.locked) continue
        this.addYield(it)
        list.splice(i, 1)
        n++
      }
    }
    if (!n) return { ok: false }
    const gained = Object.keys(this.state.materials)
      .filter((k) => this.state.materials[k] > before[k])
      .map((k) => `${materialName(k)} ×${this.state.materials[k] - before[k]}`)
    this.log('salvage', `分解了 ${n} 件裝備，得到 ${gained.join('、')}`)
    if (this.state.bag.length < D.BAG_SIZE) this.state.bagAlert = false
    return { ok: true, count: n }
  }

  /** 暫存區的裝備搬回背包（背包有空位才行）。 */
  takePending(itemId) {
    const s = this.state
    const i = s.pending.findIndex((x) => x.id === itemId)
    if (i < 0 || s.bag.length >= D.BAG_SIZE) return { ok: false, reason: '背包滿了' }
    s.bag.push(s.pending.splice(i, 1)[0])
    return { ok: true }
  }

  sortBag(key = this.state.settings.sortKey) {
    const kindOrder = { weapon: 0, armor: 1, acc: 2 }
    const cmp = {
      rarity: (a, b) => b.rarity - a.rarity || F.itemScore(b) - F.itemScore(a),
      plus: (a, b) => b.plus - a.plus || b.rarity - a.rarity,
      score: (a, b) => F.itemScore(b) - F.itemScore(a),
      slot: (a, b) => kindOrder[a.kind] - kindOrder[b.kind] || String(a.owner).localeCompare(String(b.owner)) || b.rarity - a.rarity,
      time: (a, b) => b.t - a.t || b.id - a.id,
    }[key]
    if (!cmp) return { ok: false }
    this.state.settings.sortKey = key
    this.state.bag.sort(cmp)
    return { ok: true }
  }

  /** 看過了：what 是 'bag'（背包的「新」標籤）或 'book'（圖鑑新挖到的收藏品）。 */
  markSeen(what = 'bag') {
    if (what === 'book') {
      this.state.newTreasures = []
      return
    }
    for (const it of this.state.bag) it.isNew = false
    for (const it of this.state.pending) it.isNew = false
    this.state.bagAlert = this.state.bag.length >= D.BAG_SIZE
  }

  // ---------------------------------------------------------------- 地圖

  /** 選要待哪一層：最遠到過的那一層以內都可以。 */
  selectLayer(cycle, layer) {
    const p = this.mascot().prog
    const n = D.MAPS[this.region()].length
    if (!Number.isInteger(cycle) || !Number.isInteger(layer) || cycle < 0 || layer < 0 || layer >= n) return { ok: false }
    if (cycle > p.maxCycle || (cycle === p.maxCycle && layer > p.maxLayer)) return { ok: false }
    p.cycle = cycle
    p.layer = layer
    return { ok: true }
  }

  // ---------------------------------------------------------------- 轉生與天賦

  rebirth() {
    const id = this.active
    const m = this.mascot()
    if (m.level < D.LEVEL_CAP || m.rebirths >= D.MAX_REBIRTH) return { ok: false }
    m.level = 1
    m.exp = 0
    m.rebirths++
    m.restT = 0
    m.prog.cycle = 0
    m.prog.layer = 0
    this.syncAp(id) // 回到 Lv.1，能力值照比例縮回 8 點
    m.hp = this.stats().maxHp
    this.log('rebirth', `${D.MASCOTS[id].name}轉生了！（第 ${m.rebirths} 次）多了 ${TALENT_PER_REBIRTH} 點天賦`, { rarity: 3 })
    this.emit({ type: 'rebirth', count: m.rebirths })
    return { ok: true, events: this.events }
  }

  setTalent(talentId, delta) {
    const reg = D.REGIONS[this.region()]
    if (!reg.talents.some((x) => x.id === talentId)) return { ok: false }
    const m = this.mascot()
    const cur = m.talents[talentId] || 0
    const next = cur + (delta > 0 ? 1 : -1)
    if (next < 0 || next > D.TALENT_MAX) return { ok: false }
    if (delta > 0 && this.talentPoints().free <= 0) return { ok: false }
    m.talents[talentId] = next
    this.clampHp()
    return { ok: true }
  }

  // ---------------------------------------------------------------- 能力值（AP）

  /** 能力值的狀況：總共幾點、加了幾點、還剩幾點、重新設定要幾點收藏點數。 */
  apInfo(id = this.active) {
    const m = this.mascot(id)
    const total = F.apTotal(m.level)
    const spent = F.AP_STATS.reduce((n, k) => n + m.ap[k], 0)
    return { total, spent, free: total - spent, resetCost: m.level * AP_RESET_PER_LEVEL }
  }

  /**
   * 等級變了（升級、轉生、讀存檔）之後整理能力值：沒加過的補預設、
   * 加的比現在的總點數多（轉生回 Lv.1）就照比例縮小。升級拿到的點數留著自己加，不會自動分。
   */
  syncAp(id = this.active) {
    const m = this.mascot(id)
    if (!m.ap) {
      m.ap = F.defaultAp(id, m.level)
      return
    }
    const total = F.apTotal(m.level)
    const spent = F.AP_STATS.reduce((n, k) => n + m.ap[k], 0)
    if (spent > total) m.ap = F.distributeAp({ str: 0, dex: 0, int: 0, luk: 0 }, total, m.ap)
  }

  /**
   * 加能力值（現在桌面上這隻）：adds 像 { str: 3, int: 2 }，冒險視窗按「確定」時一次送過來。
   * 每一項都要是 0 以上的整數、加起來不能超過剩下的點數，不然整組不加。不能減，要重來得花收藏點數。
   */
  addAp(adds) {
    const sum = apAddsSum(adds)
    if (!sum) return { ok: false }
    const m = this.mascot()
    if (sum > this.apInfo().free) return { ok: false, reason: '剩下的點數不夠' }
    for (const [k, v] of Object.entries(adds)) m.ap[k] += v
    this.clampHp()
    return { ok: true }
  }

  /** 預覽：照 adds 加完之後的數值（不會真的加，冒險視窗按「＋」還沒確定時顯示用）。 */
  previewAp(adds) {
    const sum = apAddsSum(adds)
    const m = this.mascot()
    if (!sum || sum > this.apInfo().free) return { ok: false }
    const keep = m.ap
    m.ap = { ...keep }
    for (const [k, v] of Object.entries(adds)) m.ap[k] += v
    try {
      return { ok: true, stats: this.stats() }
    } finally {
      m.ap = keep
    }
  }

  /**
   * 重新設定能力值，要花收藏點數（等級 × AP_RESET_PER_LEVEL）。
   * mode 'clear'：全部退回來自己重新加；'default'：恢復成這隻原本的加法（以前的 ★ 數）。
   */
  resetAp(mode) {
    if (mode !== 'clear' && mode !== 'default') return { ok: false }
    const m = this.mascot()
    const err = this.spendPoints(this.apInfo().resetCost)
    if (err) return { ok: false, reason: err }
    m.ap = mode === 'default' ? F.defaultAp(this.active, m.level) : { str: 0, dex: 0, int: 0, luk: 0 }
    this.clampHp()
    return { ok: true }
  }

  setSetting(key, value) {
    const rules = {
      autoBoss: (v) => typeof v === 'boolean',
      autoSalvage: (v) => ['off', 'common', 'rare'].includes(v),
      keepSorted: (v) => typeof v === 'boolean',
      fxMin: (v) => ['all', 'rare'].includes(v),
      autoExped: (v) => typeof v === 'boolean',
      // 稱號：auto（集滿現在這張地圖就戴那張地圖的收藏家）、none（不戴）、或達成的成就 id
      title: (v) => v === 'auto' || v === 'none' || (D.ACHIEVEMENTS.some((a) => a.id === v) && !!this.state.achievements[v]),
    }
    if (!rules[key] || !rules[key](value)) return { ok: false }
    this.state.settings[key] = value
    if (key === 'keepSorted' && value) this.sortBag()
    return { ok: true }
  }

  // ---------------------------------------------------------------- 給冒險視窗看的

  view() {
    const s = this.state
    // 裝備附上算好的數值、強化要多少材料、分解換多少，冒險視窗不用自己再算一次
    const deco = (it) => (it ? { ...it, stats: F.itemStats(it), cost: F.enhanceCost(it), yield: F.salvageYield(it), score: F.itemScore(it) } : null)
    const mascots = {}
    for (const id of D.MASCOT_ORDER) {
      const m = s.mascots[id]
      const st = this.stats(id)
      mascots[id] = {
        level: m.level,
        exp: m.exp,
        need: m.level >= D.LEVEL_CAP ? 0 : F.expNeed(m.level),
        hp: m.hp === null ? st.maxHp : m.hp,
        restT: m.restT,
        rebirths: m.rebirths,
        talents: m.talents,
        talentPoints: this.talentPoints(id),
        ap: { ...m.ap },
        apInfo: this.apInfo(id),
        expBonus: this.expBonus(id),
        equip: Object.fromEntries(SLOTS.map((slot) => [slot, deco(m.equip[slot])])),
        prog: m.prog,
        bossReady: this.bossReady(id),
        kills: m.kills,
        bossKills: m.bossKills,
        digs: m.digs,
        stats: st,
        exped: m.exped,
        expedLast: m.expedLast,
        expedEst: Object.fromEntries(EXPED_HOURS.map((h) => [h, this.expedEstimate(id, h)])),
      }
    }
    const m = this.mascot()
    return {
      active: this.active,
      region: this.region(),
      mascots,
      bag: s.bag.map(deco),
      pending: s.pending.map(deco),
      materials: s.materials,
      collection: s.collection,
      log: s.log.slice(-120),
      settings: s.settings,
      bagAlert: s.bagAlert,
      minutes: s.minutes,
      nextEncounter: m.restT > 0 ? null : Math.max(0, Math.round(m.encT || 0)),
      expedHours: EXPED_HOURS,
      points: s.points,
      tradeIn: this.tradeInPreview(),
      shop: {
        tradePoints: TRADE_POINTS,
        mats: SHOP_MATS,
        gear: SHOP_GEAR,
        exp: SHOP_EXP,
        gearLevel: Object.fromEntries(D.MASCOT_ORDER.map((id) => [id, this.shopGearLevel(id)])),
      },
      frontier: Object.fromEntries(D.REGION_ORDER.map((r) => [r, this.regionFrontier(r)])),
      explore: Object.fromEntries(D.REGION_ORDER.map((r) => [r, this.exploreProgress(r)])),
      achievements: s.achievements,
      achStats: this.achievementStats(),
      newTreasures: s.newTreasures,
      resonance: Object.fromEntries(D.REGION_ORDER.map((r) => [r, this.resonance(r)])),
      completed: Object.fromEntries(D.REGION_ORDER.map((r) => [r, this.completedLayers(r)])),
      winsForBoss: WINS_FOR_BOSS,
      restSec: REST_SEC,
      rebirth: { stat: REBIRTH_STAT, expStep: REBIRTH_EXP_STEP, expMax: REBIRTH_EXP_MAX, talents: TALENT_PER_REBIRTH },
      lastBattle: this.lastBattle,
      apGain: F.AP_GAIN,
      visible: { mascots: this.visibleMascots(), regions: this.visibleRegions() },
    }
  }
}

function materialName(id) {
  for (const r of D.REGION_ORDER) {
    const m = D.REGIONS[r].materials
    if (m.common.id === id) return m.common.name
    if (m.rare.id === id) return m.rare.name
  }
  return id
}

/** 材料加總寫成「礦砂 ×12、地心石 ×1」。 */
function matsText(mats) {
  return Object.keys(mats).filter((k) => mats[k] > 0).map((k) => `${materialName(k)} ×${mats[k]}`).join('、')
}

/** 分鐘寫成「2 小時 5 分」「12 分」。 */
function fmtDuration(min) {
  const h = Math.floor(min / 60)
  const mm = Math.floor(min % 60)
  return h ? `${h} 小時${mm ? ` ${mm} 分` : ''}` : `${mm} 分`
}

function freshCounters() {
  return { expeds: 0, legendGear: 0, maxPlus: 0, pointsEarned: 0 }
}

function freshExplore() {
  return Object.fromEntries(D.REGION_ORDER.map((r) => [r, { cycle: 0, layer: 0, digs: 0 }]))
}

/** 一組加點（{ str: 3, int: 2 }）加起來幾點；格式不對（不認識的能力值、負的、不是整數）回傳 0。 */
function apAddsSum(adds) {
  if (!adds || typeof adds !== 'object' || Array.isArray(adds)) return 0
  let sum = 0
  for (const [k, v] of Object.entries(adds)) {
    if (!F.AP_STATS.includes(k) || !Number.isInteger(v) || v < 0) return 0
    sum += v
  }
  return sum
}

/** 存檔裡的能力值：四項都是 0 以上的整數才算，不然當作還沒加過（null）。 */
function validAp(p) {
  if (!p || typeof p !== 'object') return null
  const out = {}
  for (const k of F.AP_STATS) {
    if (!Number.isInteger(p[k]) || p[k] < 0) return null
    out[k] = p[k]
  }
  return out
}

/** 存檔裡的探險：格式不對就當作沒在探險。 */
function validExped(e, layers) {
  if (!e || typeof e !== 'object' || !EXPED_HOURS.includes(e.hours)) return null
  if (![e.cycle, e.layer].every(Number.isInteger) || e.cycle < 0 || e.layer < 0 || e.layer >= layers) return null
  if (!(e.total > 0) || !(e.left >= 0)) return null
  return { cycle: e.cycle, layer: e.layer, follow: !!e.follow, hours: e.hours, total: e.total, left: Math.min(e.left, e.total) }
}

/** 裝備的格式對不對（不管認不認得它的地圖和主人）。 */
function validItem(it) {
  return it && typeof it === 'object' && Number.isInteger(it.id) && ['weapon', 'armor', 'acc'].includes(it.kind) && it.main && typeof it.region === 'string'
}

/** 認得這件裝備的地圖和主人（造型包被拿掉的話就認不得）。 */
function knownItem(it) {
  return !!D.REGIONS[it.region] && (!it.owner || !!D.MASCOTS[it.owner])
}

module.exports = { Rpg, ACTIVITY_MULT, ACTIVITY_NAME, SLOTS, WINS_FOR_BOSS, REST_SEC, HARD_CYCLE, EXPED_HOURS, materialName }
