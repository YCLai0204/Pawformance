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

// ★ 數 → 倍率
const STAR = { 1: 0.85, 2: 1, 3: 1.2 }

/** 吉祥物在這個等級、還沒穿裝備時的數值。 */
function baseStats(mascotId, level) {
  const s = D.MASCOTS[mascotId].stars
  const n = level - 1
  return {
    atk: (10 + 2.2 * n) * STAR[s.atk],
    def: (6 + 1.4 * n) * STAR[s.def],
    hp: (60 + 14 * n) * STAR[s.hp],
    spd: (10 + 1.0 * n) * STAR[s.spd],
    crit: { 1: 3, 2: 6, 3: 10 }[s.crit] + 0.1 * level,
    critDmg: 150 + { 1: 0, 2: 5, 3: 15 }[s.crit],
    eva: { 1: 2, 2: 4, 3: 6 }[s.spd],
    dig: { 1: 0, 2: 10, 3: 25 }[s.dig] + 0.3 * level,
    luck: { 1: 0, 2: 10, 3: 25 }[s.dig] + 0.3 * level,
    regen: 0,
  }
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

/** 敵人的數值。level 是這一層裡的等級（第一輪的等級），cycle 是第幾輪。 */
function enemyStats(level, cycle, boss) {
  const k = boss ? BOSS_K : ENEMY_K
  const n = displayLevel(level, cycle) - 1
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
  const pick = (arr) => arr[Math.floor(random() * arr.length)]
  let name
  let main
  let sig = null
  if (kind === 'acc') {
    const reg = D.REGIONS[region]
    name = reg.accNames[layer]
    const stat = pick(reg.seriesStats)
    main = { stat, base: round1(PCT_VALUE[stat](power) * rm) }
  } else {
    const def = D.MASCOTS[owner][kind]
    name = def.names[layer]
    const stat = kind === 'weapon' ? 'atk' : def.main
    main = { stat, base: Math.max(1, Math.round(MAIN_FLAT[stat](power) * rm)) }
    if (def.sig) sig = { stat: def.sig, value: round1(PCT_VALUE[def.sig](power) * 0.5 * rm) }
  }
  const subs = []
  const used = new Set([main.stat])
  if (sig) used.add(sig.stat)
  for (let i = 0; i < rarity; i++) {
    const pool = SUB_POOL.filter((s) => !used.has(s))
    const stat = pick(pool)
    used.add(stat)
    subs.push({ stat, value: round1(PCT_VALUE[stat](power) * 0.35 * rm) })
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
  const depth = (1 + item.layer * 0.5 + item.cycle) * 1.5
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
}
