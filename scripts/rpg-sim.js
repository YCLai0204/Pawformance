'use strict'
// 冒險模式的節奏模擬：每天開 8 小時（掛著 30%、用電腦 40%、打字 20%、玩遊戲 10%），
// 自動穿最好的裝備、有材料就強化、頭目出現就挑戰，其他七隻一直派去探險 8 小時（回來自動再出發），
// 看幾天升到幾級、打到哪一層、勝率多少、材料和收藏品夠不夠。
// 用法：node scripts/rpg-sim.js [吉祥物] [天數] [亂數種子] [noexped：不派探險 | trade：每天把收藏點數全部換稀有材料 | ap=str,int：前線這隻的能力值只加這幾項 | rebirth：到 Lv.60 就轉生]
// 改了 src/main/rpg/formulas.js 的數字之後跑一下，看節奏有沒有跑掉（目標：第一輪最深層的頭目大約一個月打倒）
// 到 Lv.60 之後自動挑戰頭目不會再試（要等升級），所以模擬當作玩家每 2 小時自己按一次「挑戰頭目」，
// 輸了去睡覺、睡飽（體力全滿）馬上再按一次（一直在打小怪時體力回不滿，只有睡飽是滿的）。
// rebirth：在 Lv.60 卡了 3 天沒有打到新的一層才轉生；轉生後天賦點數照戰鬥用的先點，
// 回到普通 1 第 1 層後像玩家一樣自己選層：打得很輕鬆就往下一層，常輸就退一層。
const path = require('path')
const { Rpg } = require(path.join(__dirname, '..', 'src', 'main', 'rpg', 'engine'))
const F = require(path.join(__dirname, '..', 'src', 'main', 'rpg', 'formulas'))
const D = require(path.join(__dirname, '..', 'src', 'renderer', 'rpg-data'))

const id = process.argv[2] || 'crab'
const days = Number(process.argv[3] || 40)
let seed = Number(process.argv[4] || 1)
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
let clock = 0
const rpg = new Rpg({ random, now: () => clock })
rpg.setActive(id)
rpg.setSetting('autoBoss', true)
const exped = process.argv[5] !== 'noexped'
const trade = process.argv.slice(5).includes('trade')
// 能力值：當作玩家升級就把點數加掉（所有吉祥物，探險的也會升級）。
// 預設照每隻原本的加法（以前的 ★ 數）；ap=str,int：前線這隻平均加這幾項，看極端的加法會不會太強
const apArg = process.argv.slice(5).find((a) => a.startsWith('ap='))
const apWant = apArg ? apArg.slice(3).split(',').filter((k) => F.AP_STATS.includes(k)) : null
function spendAp() {
  for (const mid of D.MASCOT_ORDER) {
    const m = rpg.state.mascots[mid]
    const free = F.apTotal(m.level) - F.AP_STATS.reduce((n, k) => n + m.ap[k], 0)
    if (free <= 0) continue
    const w = mid === id && apWant ? Object.fromEntries(apWant.map((k) => [k, 1])) : F.defaultAp(mid, m.level)
    m.ap = F.distributeAp(m.ap, free, w)
  }
}
if (apWant) {
  rpg.mascot().ap = { str: 0, dex: 0, int: 0, luk: 0 }
  spendAp()
}
if (exped) rpg.dispatchAll(8)

const acts = [['idle', 0.3], ['active', 0.4], ['typing', 0.2], ['game', 0.1]]
function pickAct() {
  let r = random()
  for (const [a, w] of acts) { r -= w; if (r < 0) return a }
  return 'idle'
}

function gearUp() {
  const s = rpg.state
  const m = rpg.mascot()
  for (const it of [...s.bag]) {
    if (it.kind !== 'acc' && it.owner !== id) continue
    if (it.kind === 'acc') {
      const slots = ['acc1', 'acc2']
      const weakest = slots.reduce((a, b) => (!m.equip[a] ? a : !m.equip[b] ? b : F.itemScore(m.equip[a]) <= F.itemScore(m.equip[b]) ? a : b))
      if (!m.equip[weakest] || F.itemScore(it) > F.itemScore(m.equip[weakest])) rpg.equip(it.id, weakest)
    } else if (!m.equip[it.kind] || F.itemScore(it) > F.itemScore(m.equip[it.kind])) {
      rpg.equip(it.id)
    }
  }
  // 沒用的分解
  const c = rpg.salvageCandidates({ maxRarity: 3, weaker: true })
  rpg.salvage(c.ids)
  // 強化穿著的
  for (let n = 0; n < 50; n++) {
    let any = false
    for (const slot of ['weapon', 'armor', 'acc1', 'acc2']) {
      const it = m.equip[slot]
      if (it && rpg.enhance(it.id).ok) any = true
    }
    if (!any) break
  }
}

const doRebirth = process.argv.slice(5).includes('rebirth')
// 天賦先點戰鬥用的（天空：速度、爆擊、閃避；大地：防禦、體力，最後才挖寶；水域：爆傷、回復，最後才幸運）
const TALENT_ORDER = { sky: ['gale', 'hawk', 'glide'], land: ['shell', 'sturdy', 'digger'], water: ['wave', 'tide', 'pearl'] }
function spendTalents() {
  const order = TALENT_ORDER[rpg.region()]
  let any = true
  while (any && rpg.talentPoints().free > 0) {
    any = false
    // 前兩項輪流點到滿，再點第三項
    for (const tid of order.slice(0, 2)) if (rpg.talentPoints().free > 0 && rpg.setTalent(tid, 1).ok) any = true
    if (!any && rpg.setTalent(order[2], 1).ok) any = true
  }
}
// 選層：位置用「第幾輪 × 層數 + 第幾層」排成一條線
const nLayers = D.MAPS[rpg.region()].length
const pos = (cycle, layer) => cycle * nLayers + layer
let win30 = 0
let lose30 = 0
function pickLayer() {
  const p = rpg.mascot().prog
  const cur = pos(p.cycle, p.layer)
  const max = pos(p.maxCycle, p.maxLayer)
  let next = cur
  if (cur < max && lose30 === 0 && win30 >= 5) next = cur + 1 // 很輕鬆：往下一層
  else if (cur > 0 && lose30 > 0 && lose30 >= win30 * 0.2) next = cur - 1 // 常輸：退一層
  if (next !== cur) rpg.selectLayer(Math.floor(next / nLayers), next % nLayers)
  win30 = 0
  lose30 = 0
}
let lastManualBoss = -Infinity
let rested = false // 剛睡飽（體力全滿）
const DAY_MS = 8 * 3600 * 1000 // 模擬裡的一天是開著 8 小時
let progressAt = 0 // 最後一次打到新的一層（或剛到 Lv.60）的時間
let lastFrontier = -1
let wasCapped = false

const stat = { win: 0, lose: 0, draw: 0, bossWin: 0, bossLose: 0, rests: 0 }
const firsts = {}
const achDay = []
const rebirthDay = []
const STEP = 5
let day = 0
function count(ev) {
  for (const e of ev) {
    if (e.type === 'battle') {
      const b = e.battle
      if (b.enemy.boss) stat[b.result === 'win' ? 'bossWin' : 'bossLose']++
      else {
        stat[b.result]++
        if (b.result === 'win') win30++
        else lose30++
      }
    }
    if (e.type === 'nap') stat.rests++
    if (e.type === 'rested') rested = true
    if (e.type === 'exped') stat.exped = (stat.exped || 0) + 1
    if (e.type === 'achieve') achDay.push(`${D.ACHIEVEMENTS.find((a) => a.id === e.id).title}(${day})`)
  }
}
for (let d = 1; d <= days; d++) {
  day = d
  let act = pickAct()
  for (let t = 0; t < 8 * 3600; t += STEP) {
    if (t % 600 === 0) act = pickAct()
    clock += STEP * 1000
    count(rpg.tick(STEP, act))
    if (t % 1800 === 0) {
      spendAp()
      gearUp()
      const m = rpg.mascot()
      const capped = m.level >= D.LEVEL_CAP
      const front = pos(m.prog.maxCycle, m.prog.maxLayer)
      if (front !== lastFrontier || (capped && !wasCapped)) progressAt = clock
      lastFrontier = front
      wasCapped = capped
      if (doRebirth && capped && clock - progressAt >= 3 * DAY_MS && rpg.rebirth().ok) {
        rebirthDay.push(d)
        wasCapped = false
        spendTalents()
        spendAp()
      } else if (doRebirth) {
        pickLayer()
      }
    }
    // 到上限之後自動挑戰不會再試：當作玩家每 2 小時自己按一次，輸了睡飽（體力全滿）馬上再按一次
    const m = rpg.mascot()
    if (m.level >= D.LEVEL_CAP && m.restT <= 0 && (rested || clock - lastManualBoss >= 2 * 3600 * 1000) && rpg.bossReady()) {
      if (!rested) lastManualBoss = clock
      rested = false
      count(rpg.challengeBoss().events)
    }
    rested = false
  }
  // trade：每天把多的收藏品換成點數，全部換這張地圖的稀有材料（看兌換會不會讓節奏快太多）
  if (trade) {
    rpg.tradeIn()
    while (rpg.buyMaterial(rpg.region(), 'rare', 1).ok) stat.bought = (stat.bought || 0) + 1
  }
  const m = rpg.mascot()
  const key = `${D.cycleName(m.prog.maxCycle)} 第${m.prog.maxLayer + 1}層`
  if (!firsts[key]) firsts[key] = d
  const st = rpg.stats()
  if (d % 5 === 0 || d <= 3) {
    const here = doRebirth ? `（轉${m.rebirths}，在${D.cycleName(m.prog.cycle)} 第${m.prog.layer + 1}層）` : ''
    console.log(`第 ${String(d).padStart(3)} 天 Lv.${m.level} ${key}${here} 勝${stat.win} 負${stat.lose} 平${stat.draw} 頭目 ${stat.bossWin}/${stat.bossWin + stat.bossLose} ` +
      `攻${st.atk.toFixed(0)} 防${st.def.toFixed(0)} 體${st.maxHp.toFixed(0)} 速${st.spd.toFixed(0)} 收藏${Object.keys(rpg.state.collection).length} 背包${rpg.state.bag.length} 探險回來${stat.exped || 0}趟 ` +
      `多的收藏品${rpg.tradeInPreview().count}個=${rpg.tradeInPreview().points}點 ` +
      `探險到 ${D.REGION_ORDER.map((r) => { const f = rpg.regionFrontier(r); return `${D.REGIONS[r].name}${f.cycle ? `${f.cycle + 1}輪` : ''}第${f.layer + 1}層` }).join('/')}`)
  }
}
console.log('第一次到：', firsts)
if (doRebirth) console.log('轉生的那天：', rebirthDay.join('、') || '沒有', ' 天賦：', JSON.stringify(rpg.mascot().talents))
console.log('材料', rpg.state.materials, trade ? `（兌換了稀有材料 ${stat.bought || 0} 個）` : '')
const region = rpg.region()
const have = (tr) => rpg.state.collection[tr.id] > 0
console.log('收藏品', D.REGION_ORDER.map((r) => `${D.REGIONS[r].name} ${D.MAPS[r].reduce((n, L) => n + L.treasures.filter(have).length, 0)}/20`).join('、'), `（${D.REGIONS[region].name}是這隻的地圖）`)
console.log('夥伴等級', D.MASCOT_ORDER.map((m) => `${D.MASCOTS[m].name} Lv.${rpg.state.mascots[m].level}`).join('、'))
console.log(`成就 ${achDay.length} / ${D.ACHIEVEMENTS.length}（第幾天）：${achDay.join('、')}`)
