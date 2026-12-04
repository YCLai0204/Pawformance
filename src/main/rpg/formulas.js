'use strict'

/**
 * 冒險模式的數值公式：升級要多少經驗、吉祥物和敵人的數值、裝備的數值。
 * 數字是第一版，照 scripts/rpg-sim.js 的模擬結果調過；企劃見 docs/rpg.md。
 */

const D = require('../../renderer/rpg-data')

/** 第 L 級升到下一級要多少經驗。 */
function expNeed(level) {
  return Math.round(10 * (20 + 3 * Math.pow(level, 1.8)))
}

// ---------------------------------------------------------------- 能力值（AP）

/**
 * 能力值（docs/skins.md「能力加點」）：STR、DEX、INT、LUK（力量、敏捷、智力、幸運）。
 * Lv.1 有 8 點，每升一級多 4 點，自己加；每加 1 點就直接加上 AP_GAIN 那麼多的數值，沒有乘法。
 * 四項平均加（每項每級 1 點）的數值跟以前 ★★ 的成長一樣；每一項想加多少都可以，沒有上限。
 */
const AP_STATS = ['str', 'dex', 'int', 'luk']
const AP_START = 8
const AP_PER_LEVEL = 4

// 每加 1 點，直接加多少（負的是代價）。平均加的時候這些都抵消，等於以前的 ★★（見 baseStats），
// 所以這張表只決定「偏重某一項」好不好；數字照 scripts/rpg-sim.js 的 ap= 模擬調過（docs/skins.md「能力加點」）
const AP_GAIN = {
  str: { atk: 1, hp: 4, spd: -0.05 },                    // 力量：攻擊、體力；越壯越笨重，速度會慢一點
  dex: { spd: 0.5, eva: 0.15, crit: 0.05, critDmg: 1.5 }, // 敏捷：速度、閃避、爆擊（%）
  int: { def: 1.2, hp: 6, regen: 0.2 },                   // 智力：防禦、體力、體力回復（%）
  luk: { crit: 0.2, critDmg: 0.4, dig: 0.3, luck: 0.3 },  // 幸運：爆擊、挖掘速度、幸運（%）
}

function apTotal(level) {
  return AP_START + AP_PER_LEVEL * (level - 1)
}

/**
 * 把 free 點照 weights 的比例加到 ap 上。
 * 一次一點，給「離目標還差最多」的那一項，最後的分配最接近目標比例。
 */
function distributeAp(ap, free, weights) {
  const out = { ...ap }
  const wSum = AP_STATS.reduce((n, k) => n + Math.max(0, weights[k] || 0), 0)
  if (!(wSum > 0)) return out
  const total = AP_STATS.reduce((n, k) => n + out[k], 0) + free
  for (let i = 0; i < free; i++) {
    let best = null
    let bestGap = -Infinity
    for (const k of AP_STATS) {
      if (!(weights[k] > 0)) continue
      const gap = (weights[k] / wSum) * total - out[k]
      if (gap > bestGap) {
        bestGap = gap
        best = k
      }
    }
    if (!best) break // 沒有比重：留著
    out[best]++
  }
  return out
}

// 以前 ★ 數的比重（★、★★、★★★ 大約 1 : 4 : 8）
const STAR_WEIGHT = { 1: 1, 2: 4, 3: 8 }

/**
 * 原本 8 隻的預設加法：照以前的 ★ 數換算（力量看攻擊、敏捷看速度和爆擊、智力看防禦和體力、幸運看爆擊和挖寶），
 * 每一項至少有一點比重（+4），不會有哪一項幾乎沒加、整隻變得很脆。
 */
function defaultAp(mascotId, level) {
  const def = D.MASCOTS[mascotId]
  // 造型包的角色：pack.json 的 ap 是 Lv.1 那 8 點怎麼分，照這個比例把現在的點數分完（同原本的照 ★ 數）；沒給就平均
  if (!def.stars) {
    const w = def.ap || { str: 1, dex: 1, int: 1, luk: 1 }
    return distributeAp({ str: 0, dex: 0, int: 0, luk: 0 }, apTotal(level), w)
  }
  const s = def.stars
  const w = (k) => STAR_WEIGHT[s[k]] || 4
  const weights = { str: 4 + 2 * w('atk'), dex: 4 + w('spd') + w('crit'), int: 4 + w('def') + w('hp'), luk: 4 + (w('crit') + w('dig')) / 2 }
  const zero = { str: 0, dex: 0, int: 0, luk: 0 }
  return distributeAp(zero, apTotal(level), weights)
}

/** 以前 ★★ 的成長：四項平均加（每項 L+1 點）的時候剛好是這樣。 */
function evenStats(level) {
  const n = level - 1
  return {
    atk: 10 + 2.2 * n,
    def: 6 + 1.4 * n,
    hp: 60 + 14 * n,
    spd: 10 + 1.0 * n,
    crit: 6 + 0.1 * level,
    critDmg: 155,
    eva: 4,
    dig: 10 + 0.3 * level,
    luck: 10 + 0.3 * level,
    regen: 0,
  }
}

// 這些數值不校正：平均加的時候是額外的（體力回復以前沒有）
const AP_EXTRA = new Set(['regen'])

/**
 * 吉祥物在這個等級、照這樣加能力值、還沒穿裝備時的數值。還沒加的點數不算。
 * 從「平均加」的數值出發，每項比平均（L+1 點）多加或少加幾點，就照 AP_GAIN 直接加減，沒有乘法；
 * 所以四項平均加永遠等於以前的 ★★，改 AP_GAIN 只會改變「偏重某一項」的效果。
 */
function baseStats(level, ap) {
  const st = evenStats(level)
  const even = level + 1
  for (const a of AP_STATS) {
    const pts = Math.max(0, (ap || {})[a] || 0)
    for (const [k, v] of Object.entries(AP_GAIN[a])) st[k] += v * (AP_EXTRA.has(k) ? pts : pts - even)
  }
  for (const k of Object.keys(st)) st[k] = Math.max(0, st[k])
  st.spd = Math.max(1, st.spd)
  st.critDmg = Math.max(100, st.critDmg)
  return st
}

// ---------------------------------------------------------------- 敵人

// 一般敵人、頭目跟同等級吉祥物（★★）比起來的倍率
const ENEMY_K = { atk: 0.55, def: 0.7, hp: 0.7, spd: 0.95 }
const BOSS_K = { atk: 1.1, def: 1.0, hp: 2.9, spd: 1.0 }
// 第二輪以後敵人的等級接著往上算：普通 2 的第 1 層從 Lv.36 開始（模擬發現照企劃的「數值 ×1.6」，
// 新一輪的第 1 層比上一輪的最深層弱太多，一下就打穿了）
const CYCLE_LEVELS = 35

/** 實際的等級：第幾輪（0 = 普通 1）的這一層裡的等級。 */
function displayLevel(level, cycle) {
  return level + cycle * CYCLE_LEVELS
}

// 普通 3 以後（超過 Lv.70）敵人的數值長慢一點：超過的等級只算 SOFT_SLOPE 倍。
// 等級照樣往上顯示、越深一定越強，只是吉祥物最多 Lv.60，照原本的速度長下去轉生 10 次也追不上
// （2026-12-04 模擬：困難 1 要 254～781 天才進得去，10 轉用完也只到困難 1 第 1～2 層）
const SOFT_LEVEL = 70
const SOFT_SLOPE = 0.8
// 裝備也要跟著長慢，而且要比敵人更慢：裝備的攻擊、攻擊 %、爆傷會乘在一起（長得比直線快），
// 跟敵人一樣快的話打過某一層之後拿到的裝備讓下一層更好打，一路打穿（模擬看到一年打到困難 98）。
// 0.8／0.3 是 2026-12-04 用 rpg-sim 的 rebirth 試出來的（見 docs/rpg.md「普通 3 以後」）
const GEAR_SLOPE = 0.3

/** 敵人的數值用的等級：Lv.70 以內照原本，超過的部分長慢一點。 */
function enemyPower(lv) {
  return lv <= SOFT_LEVEL ? lv : SOFT_LEVEL + (lv - SOFT_LEVEL) * SOFT_SLOPE
}

/** 裝備的數值用的等級：Lv.70 以內照原本，超過的部分比敵人長得更慢。 */
function gearPower(lv) {
  return lv <= SOFT_LEVEL ? lv : SOFT_LEVEL + (lv - SOFT_LEVEL) * GEAR_SLOPE
}

/** 敵人的數值。level 是這一層裡的等級（第一輪的等級），cycle 是第幾輪。 */
function enemyStats(level, cycle, boss) {
  const k = boss ? BOSS_K : ENEMY_K
  const n = enemyPower(displayLevel(level, cycle)) - 1
  const hp = (60 + 14 * n) * k.hp
  return {
    atk: (10 + 2.2 * n) * k.atk,
    def: (6 + 1.4 * n) * k.def,
    hp,
    maxHp: hp,
    spd: (10 + 1.0 * n) * k.spd,
    crit: boss ? 10 : 5,
    critDmg: 150,
    eva: 3,
  }
}

// ---------------------------------------------------------------- 裝備

const RARITY_MULT = [1, 1.15, 1.32, 1.55]
const PLUS_STEP = 0.08 // 每 +1 主要數值多幾成
const MAX_PLUS = 10

// 主要數值是一般數字的（武器的攻擊、護身的防禦或體力）
const MAIN_FLAT = {
  atk: (p) => 0.3 * (10 + 2.2 * p),
  def: (p) => 0.35 * (6 + 1.4 * p),
  hp: (p) => 0.3 * (60 + 14 * p),
}

// 百分比的數值（飾品的主要數值、詞條、專屬裝備固定多給的）在這個強度下是多少
const PCT_VALUE = {
  atkP: (p) => 4 + 0.25 * p,
  defP: (p) => 4 + 0.25 * p,
  hpP: (p) => 4 + 0.25 * p,
  spdP: (p) => 4 + 0.25 * p,
  crit: (p) => 2 + 0.08 * p,
  eva: (p) => 1.5 + 0.05 * p,
  critDmg: (p) => 8 + 0.4 * p,
  dig: (p) => 6 + 0.3 * p,
  luck: (p) => 6 + 0.3 * p,
  regen: (p) => 10 + 0.5 * p,
}

const SUB_POOL = ['atkP', 'defP', 'hpP', 'spdP', 'crit', 'critDmg', 'eva', 'dig', 'luck']

const round1 = (v) => Math.round(v * 10) / 10

/**
 * 產生一件裝備。kind：'weapon' | 'armor' | 'acc'；owner 是專屬裝備屬於哪一隻（飾品是 null）；
 * region 是哪張地圖掉的（專屬裝備就是那隻吉祥物的地區）；power 是掉落敵人的實際等級（含輪次）。
 */
function makeItem({ id, kind, owner, region, layer, cycle, power, rarity, random, time }) {
  const rm = RARITY_MULT[rarity]
  // 數值照敵人用的等級算（超過 Lv.70 長慢一點），不然敵人長慢了、裝備照原本的速度長，越後面越容易
  const p = gearPower(power)
  const pick = (arr) => arr[Math.floor(random() * arr.length)]
  let name
  let main
  let sig = null
  if (kind === 'acc') {
    const reg = D.REGIONS[region]
    name = reg.accNames[D.gearTier(region, layer)]
    const stat = pick(reg.seriesStats)
    main = { stat, base: round1(PCT_VALUE[stat](p) * rm) }
  } else {
    const def = D.MASCOTS[owner][kind]
    name = def.names[D.gearTier(region, layer)]
    const stat = kind === 'weapon' ? 'atk' : def.main
    main = { stat, base: Math.max(1, Math.round(MAIN_FLAT[stat](p) * rm)) }
    if (def.sig) sig = { stat: def.sig, value: round1(PCT_VALUE[def.sig](p) * 0.5 * rm) }
  }
  const subs = []
  const used = new Set([main.stat])
  if (sig) used.add(sig.stat)
  for (let i = 0; i < rarity; i++) {
    const pool = SUB_POOL.filter((s) => !used.has(s))
    const stat = pick(pool)
    used.add(stat)
    subs.push({ stat, value: round1(PCT_VALUE[stat](p) * 0.35 * rm) })
  }
  return { id, kind, owner: owner || null, region, layer, cycle, power, rarity, name, main, sig, subs, plus: 0, locked: false, isNew: true, t: time }
}

/** 主要數值加上強化後是多少。 */
function mainValue(item) {
  const v = item.main.base * (1 + PLUS_STEP * item.plus)
  return item.main.stat in MAIN_FLAT ? Math.round(v) : round1(v)
}

/** 裝備的所有數值（主要數值含強化、專屬固定加的、詞條）。 */
function itemStats(item) {
  const out = [{ stat: item.main.stat, value: mainValue(item), main: true }]
  if (item.sig) out.push({ stat: item.sig.stat, value: item.sig.value, sig: true })
  for (const s of item.subs) out.push({ stat: s.stat, value: s.value })
  return out
}

/** 大概有多強，用來比「比現在穿的弱」、排序。 */
function itemScore(item) {
  return RARITY_MULT[item.rarity] * (item.power + 10) * (1 + PLUS_STEP * item.plus) * (1 + 0.12 * item.subs.length)
}

/** 強化到下一級要多少材料（common、rare）；越深的層、越後面的輪次掉的裝備要越多。 */
function enhanceCost(item) {
  if (item.plus >= MAX_PLUS) return null
  const depth = (1 + D.layerDepth(item.region, item.layer) * 0.5 + item.cycle) * 1.5
  return { common: Math.round((3 + 2 * item.plus) * depth), rare: item.plus >= 5 ? Math.round((item.plus - 3) * depth) : 0 }
}

/** 分解能換到多少材料。 */
function salvageYield(item) {
  return {
    common: Math.floor([1, 3, 6, 12][item.rarity] * (1 + 0.5 * item.plus)),
    rare: [0, 0, 1, 3][item.rarity] + Math.floor(item.plus / 3),
  }
}

module.exports = {
  expNeed,
  baseStats,
  AP_STATS,
  AP_GAIN,
  apTotal,
  distributeAp,
  defaultAp,
  enemyStats,
  displayLevel,
  makeItem,
  mainValue,
  itemStats,
  itemScore,
  enhanceCost,
  salvageYield,
  MAX_PLUS,
  CYCLE_LEVELS,
  SOFT_LEVEL,
  SOFT_SLOPE,
  enemyPower,
  gearPower,
  GEAR_SLOPE,
}
