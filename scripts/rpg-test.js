'use strict'
// 冒險模式引擎的動作檢查（穿裝備、強化、分解、背包滿、轉生、天賦、存檔讀檔）：node scripts/rpg-test.js
const path = require('path')
const assert = require('assert')
const { Rpg } = require(path.join(__dirname, '..', 'src', 'main', 'rpg', 'engine'))
const D = require(path.join(__dirname, '..', 'src', 'renderer', 'rpg-data'))

let seed = 42
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const rpg = new Rpg({ random, now: () => 1 })
rpg.setActive('crab')

// 跑 20 小時
for (let t = 0; t < 20 * 3600; t += 5) rpg.tick(5, 'active')
const s = rpg.state
console.log('Lv', rpg.mascot().level, '背包', s.bag.length, '材料', s.materials.ore, s.materials.corestone, '收藏', Object.keys(s.collection).length)
assert(rpg.mascot().level > 5, '20 小時應該升好幾級')
assert(s.bag.length > 0, '應該有裝備')

// 一鍵換上最強
const r1 = rpg.autoEquip()
const eq = rpg.mascot().equip
console.log('換上', r1.changed, Object.fromEntries(Object.entries(eq).map(([k, v]) => [k, v && `${v.name}(${v.rarity})`])))
assert(r1.changed > 0)
const r2 = rpg.autoEquip()
assert.strictEqual(r2.changed, 0, '再按一次不該再換')
// 裝備不會重複出現在背包和身上
const ids = new Set()
for (const it of [...s.bag, ...s.pending, ...Object.values(eq).filter(Boolean)]) {
  assert(!ids.has(it.id), `裝備 ${it.id} 重複了`)
  ids.add(it.id)
}

// 強化
s.materials.ore = 9999
s.materials.corestone = 999
const w = eq.weapon || eq.armor || eq.acc1
const before = rpg.stats().atk
for (let i = 0; i < 12; i++) rpg.enhance(w.id)
assert.strictEqual(w.plus, 10, '強化到 +10 就停')
console.log('強化後攻擊', before.toFixed(1), '→', rpg.stats().atk.toFixed(1))

// 上鎖的不會被分解
const victim = s.bag[0]
rpg.lock(victim.id, true)
const cand = rpg.salvageCandidates({ maxRarity: 3 })
assert(!cand.ids.includes(victim.id), '上鎖的不該出現在候選')
const n = s.bag.length
rpg.salvage(cand.ids)
assert.strictEqual(s.bag.length, n - cand.ids.length)
assert(s.bag.some((x) => x.id === victim.id), '上鎖的還在')

// 選層：不能跳到還沒到的層
assert.strictEqual(rpg.selectLayer(0, 4).ok, rpg.mascot().prog.maxLayer >= 4)
assert.strictEqual(rpg.selectLayer(5, 0).ok, false)

// 轉生與天賦
assert.strictEqual(rpg.rebirth().ok, false, '還沒到上限不能轉生')
rpg.mascot().level = D.LEVEL_CAP
assert.strictEqual(rpg.rebirth().ok, true)
assert.strictEqual(rpg.mascot().level, 1)
assert.strictEqual(rpg.mascot().rebirths, 1)
assert.strictEqual(rpg.setTalent('shell', 1).ok, true)
assert.strictEqual(rpg.setTalent('shell', 1).ok, true)
assert.strictEqual(rpg.setTalent('shell', 1).ok, true)
assert.strictEqual(rpg.setTalent('sturdy', 1).ok, false, '點數用完了')
assert.strictEqual(rpg.setTalent('gale', 1).ok, false, '別的地區的天賦不能點')
assert.strictEqual(rpg.resonance('land'), 1)

// 背包滿了
s.bag.length = 0
for (let i = 0; i < D.BAG_SIZE; i++) s.bag.push({ ...victim, id: 100000 + i, locked: false })
const ore = s.materials.ore
rpg.receive({ ...victim, id: 999999, rarity: 0 })
assert.strictEqual(s.bag.length, D.BAG_SIZE)
assert(s.materials.ore > ore, '背包滿了普通裝備直接分解')
rpg.receive({ ...victim, id: 999998, rarity: 3 })
assert.strictEqual(s.pending.length, 1, '傳說放進暫存區')
assert(s.bagAlert)

// 存檔、讀檔
const json = JSON.parse(JSON.stringify(rpg.toJSON()))
const b = new Rpg({ random, now: () => 1 })
b.load(json)
b.setActive('crab')
assert.strictEqual(b.mascot().rebirths, 1)
assert.strictEqual(b.state.bag.length, D.BAG_SIZE)
assert.strictEqual(b.state.pending.length, 1)
b.load(null)
assert.strictEqual(b.mascot().level, 1, '讀不懂的存檔從頭開始')
b.load({ mascots: { crab: { level: 7 } }, bag: [{ junk: true }] })
assert.strictEqual(b.state.mascots.crab.level, 7)
assert.strictEqual(b.state.bag.length, 0, '壞掉的裝備丟掉')

// 換角色、view
rpg.setActive('dolphin')
const v = rpg.view()
assert.strictEqual(v.active, 'dolphin')
assert.strictEqual(v.region, 'water')
assert(v.mascots.crab.equip.weapon === null || v.mascots.crab.equip.weapon.stats)

// 困難限定的收藏品：普通的輪次挖不到，困難以上才挖得到；不影響「集滿一層」
const hardOf = (region, layer) => D.MAPS[region][layer].hard.id
const c = new Rpg({ random, now: () => 1 })
c.setActive('dolphin')
for (let i = 0; i < 3000; i++) c.dig()
assert(!c.state.collection[hardOf('water', 0)], '普通 1 挖不到困難限定的')
c.mascot().prog.cycle = 3
for (let i = 0; i < 3000; i++) c.dig()
assert(c.state.collection[hardOf('water', 0)] > 0, '困難 1 挖得到困難限定的')
assert.strictEqual(D.TREASURES[hardOf('water', 0)].rarity, 3)
const before2 = c.completedLayers('water')
c.dig({ hard: true })
assert.strictEqual(c.completedLayers('water'), before2, '困難限定的不算在「集滿一層」裡')
console.log('全部通過')
