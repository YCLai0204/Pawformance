'use strict'
// 冒險模式引擎的動作檢查（穿裝備、強化、分解、背包滿、轉生、天賦、存檔讀檔、探險）：node scripts/rpg-test.js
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
// 轉生的好處：每轉攻防體速 +3%、經驗每轉 +20%（最多算 10 轉 = 3 倍）
assert(Math.abs(rpg.expBonus() - 1.2) < 1e-9, '轉 1 次經驗 ×1.2')
{
  const m = rpg.mascot()
  const before = rpg.stats()
  m.rebirths = 2
  const after = rpg.stats()
  assert(after.atk > before.atk && after.def > before.def && after.maxHp > before.maxHp && after.spd > before.spd, '多轉一次攻防體速都變高')
  m.rebirths = 10
  assert(Math.abs(rpg.expBonus() - 3) < 1e-9, '10 轉經驗 3 倍')
  m.rebirths = 1
}
// 大地的天賦：利爪加攻擊
assert(D.REGIONS.land.talents.some((t) => t.id === 'claw' && t.stat === 'atkP'))
assert(!D.REGIONS.land.talents.some((t) => t.id === 'digger'), '掘土拿掉了')
// 普通 3 以後（超過 Lv.70）敵人的數值長慢一點，但越深還是越強
{
  const F = require(path.join(__dirname, '..', 'src', 'main', 'rpg', 'formulas'))
  assert.strictEqual(F.enemyPower(70), 70)
  assert(Math.abs(F.enemyPower(106) - (70 + 36 * F.SOFT_SLOPE)) < 1e-9)
  assert(F.SOFT_SLOPE < 1 && F.GEAR_SLOPE < F.SOFT_SLOPE, '裝備比敵人長得更慢，不然會一路打穿')
  assert(Math.abs(F.enemyStats(1, 3, false).atk - (10 + 2.2 * (F.enemyPower(106) - 1)) * 0.55) < 1e-9, '困難 1 第 1 層照長慢的等級算')
  assert.strictEqual(F.enemyStats(35, 0, false).atk, (10 + 2.2 * 34) * 0.55, '普通 1、2 不變')
  for (let lv = 2; lv <= 300; lv++) assert(F.enemyStats(lv, 0, false).hp > F.enemyStats(lv - 1, 0, false).hp, '越深一定越強')
  // 裝備：Lv.70 以內照原本，超過的照 GEAR_SLOPE 長
  const mk = (power) => F.makeItem({ id: 1, kind: 'weapon', owner: 'crab', region: 'land', layer: 0, cycle: 0, power, rarity: 0, random: () => 0, time: 0 })
  assert.strictEqual(mk(70).main.base, Math.max(1, Math.round(0.3 * (10 + 2.2 * 70))))
  assert.strictEqual(mk(170).main.base, Math.max(1, Math.round(0.3 * (10 + 2.2 * F.gearPower(170)))))
  assert.strictEqual(mk(170).power, 170, '裝備上顯示的等級不變')
}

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
// 舊存檔點在「掘土」的天賦點數退回來重點，紀錄裡說一聲
{
  const old = JSON.parse(JSON.stringify(json))
  old.mascots.crab.rebirths = 2
  old.mascots.crab.talents = { digger: 4, shell: 2 }
  b.load(old)
  b.setActive('crab')
  assert.deepStrictEqual(b.mascot().talents, { shell: 2 }, '掘土的點數拿掉')
  assert.strictEqual(b.talentPoints().free, 4, '退回 4 點可以重新點')
  assert(b.state.log.some((l) => l.text.includes('掘土') && l.text.includes('利爪')), '紀錄裡說掘土換成利爪')
}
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

// 探險：前線不挖寶，閒著的派出去，時間到帶回材料、收藏品、一點經驗
const x = new Rpg({ random, now: () => 1 })
x.setActive('crab')
const matSum = () => Object.values(x.state.materials).reduce((a, b) => a + b, 0)
for (let t = 0; t < 3600; t += 5) x.tick(5, 'active')
assert.strictEqual(matSum(), 0, '前線一小時不該挖到東西')
assert.strictEqual(x.startExpedition('crab', 8).ok, false, '桌面上那隻不能派')
assert.strictEqual(x.startExpedition('bear', 3).ok, false, '只能選 1、4、8 小時')
assert.strictEqual(x.startExpedition('bear', 8, 0, 2).ok, false, '還沒有夥伴到過的層不能去')
assert.strictEqual(x.dispatchAll(8).count, 7, '其他七隻都派出去')
assert.strictEqual(x.dispatchAll(8).ok, false, '都出去了就沒得派')
assert(x.state.mascots.bear.exped.follow, '沒指定哪一層就跟著前線')
// 前線打到第 3 層：還在路上的不變，下一趟去第 3 層
x.mascot().prog.maxLayer = 2
assert.strictEqual(x.state.mascots.bear.exped.layer, 0)
let back = 0
for (let t = 0; t < 8 * 3600 + 10; t += 5) back += x.tick(5, 'idle').filter((e) => e.type === 'exped').length
assert.strictEqual(back, 7, '八小時後七隻都回來了')
assert(matSum() > 0, '探險帶回材料')
assert(x.state.mascots.bear.level > 1, '探險的拿到經驗')
assert(x.state.mascots.bear.exped && x.state.mascots.bear.exped.layer === 2, '自動再出發，去現在最遠的那一層')
assert.strictEqual(x.state.mascots.bird.exped.layer, 0, '別張地圖的不受影響')
console.log('探險 8 小時：材料', x.state.materials, '收藏', Object.keys(x.state.collection).length, '黑熊 Lv', x.state.mascots.bear.level)
// 提早叫回來：照走的時間算、沒有長時間加成
const d0 = x.state.mascots.bear.digs
for (let t = 0; t < 3600; t += 5) x.tick(5, 'idle')
assert.strictEqual(x.recallExpedition('bear').ok, true)
const dug = x.state.mascots.bear.digs - d0
assert(dug >= 4 && dug <= 9, `走一小時大約挖 6 次（實際 ${dug}）`)
assert.strictEqual(x.state.mascots.bear.exped, null, '叫回來的不會自動再出發')
assert(x.state.mascots.bear.expedLast.early)
// 指定哪一層：一直去那一層
assert.strictEqual(x.startExpedition('bear', 1, 0, 1).ok, true)
assert.strictEqual(x.state.mascots.bear.exped.follow, false)
for (let t = 0; t < 3600 + 10; t += 5) x.tick(5, 'idle')
assert.strictEqual(x.state.mascots.bear.exped.layer, 1, '指定的那一層再出發還是去那一層')
// 正在探險的換到桌面上：提早回來
const ev = x.setActive('bear')
assert(ev.some((e) => e.type === 'exped'), '換上桌面時提早回來')
assert.strictEqual(x.state.mascots.bear.exped, null)
assert(x.state.mascots.crab.exped === null, '換下來的不會自己出發')
// 關掉自動再出發
x.setSetting('autoExped', false)
x.startExpedition('crab', 1)
for (let t = 0; t < 3600 + 10; t += 5) x.tick(5, 'idle')
assert.strictEqual(x.state.mascots.crab.exped, null, '關掉自動再出發就在家等')
// 存檔：探險中的保留，壞掉的丟掉
x.startExpedition('crab', 4)
const y = new Rpg({ random, now: () => 1 })
y.load(JSON.parse(JSON.stringify(x.toJSON())))
assert.strictEqual(y.state.mascots.crab.exped.hours, 4, '探險中讀檔後還在探險')
assert.strictEqual(y.state.mascots.dolphin.exped.follow, true)
y.load({ mascots: { crab: { exped: { hours: 5, cycle: 0, layer: 0, total: 1, left: 1 } }, bear: { digP: 0.5 } } })
assert.strictEqual(y.state.mascots.crab.exped, null, '格式不對的探險丟掉')
y.load({ mascots: { crab: { exped: { hours: 1, cycle: 0, layer: 99, total: 3600, left: 60 } } } })
assert.strictEqual(y.state.mascots.crab.exped, null, '沒有這一層的探險丟掉')
assert.strictEqual(y.startExpedition('__proto__', 1).ok, false, '不認識的吉祥物不能派')
assert.strictEqual(y.recallExpedition('toString').ok, false)
assert(!('digP' in y.state.mascots.bear), '舊版的挖寶進度拿掉')
// 讀進來時桌面上那隻還掛著探險：下一次 tick 算提早回來
y.load({ mascots: { crab: { exped: { hours: 1, cycle: 0, layer: 0, total: 3600, left: 600 } } } })
y.active = 'crab'
assert(y.tick(5, 'idle').some((e) => e.type === 'exped'))
assert.strictEqual(y.state.mascots.crab.exped, null)

// 探路：探險在最遠那一層挖滿次數就能往下一層，不用靠前線；只能探到這一輪的最後一層
const q = new Rpg({ random, now: () => 1 })
q.setActive('crab')
const need0 = q.exploreProgress('sky').need
assert.strictEqual(q.addExplore('sky', 0, 0, need0 - 1), null)
assert.strictEqual(q.exploreProgress('sky').digs, need0 - 1)
assert.strictEqual(q.addExplore('sky', 0, 1, 999), null, '不是最遠那一層不算')
assert.strictEqual(q.addExplore('sky', 0, 0, 1), 1, '挖滿就探到第 2 層')
assert.deepStrictEqual(q.regionFrontier('sky'), { cycle: 0, layer: 1 })
assert(q.canGo('sky', 0, 1))
assert.strictEqual(q.exploreProgress('sky').digs, 0)
assert.deepStrictEqual(q.regionFrontier('water'), { cycle: 0, layer: 0 }, '別張地圖不受影響')
// 探到這一輪的底就停
q.state.explore.sky = { cycle: 0, layer: 4, digs: 0 }
assert.strictEqual(q.exploreProgress('sky').need, null)
assert.strictEqual(q.addExplore('sky', 0, 4, 99999), null, '不能自己探進下一輪')
// 前線進到下一輪之後，舊的探路進度不算
q.state.mascots.bird.prog.maxCycle = 1
q.state.mascots.bird.prog.maxLayer = 0
assert.deepStrictEqual(q.regionFrontier('sky'), { cycle: 1, layer: 0 })
// 實際探險：挖滿的那一趟回來就探到下一層，跟著前線的下一趟去新的那一層
q.state.explore.water = { cycle: 0, layer: 0, digs: q.exploreProgress('water').need - 1 }
q.startExpedition('turtle', 1)
for (let t = 0; t < 3600 + 10; t += 5) q.tick(5, 'idle')
assert.deepStrictEqual(q.regionFrontier('water'), { cycle: 0, layer: 1 })
assert.strictEqual(q.state.mascots.turtle.exped.layer, 1, '自動再出發去新探到的那一層')
assert(q.state.log.some((e) => e.text.includes('探路探到')), '紀錄寫探到哪一層')
// 存檔
const q2 = new Rpg({ random, now: () => 1 })
q2.load(JSON.parse(JSON.stringify(q.toJSON())))
assert.deepStrictEqual(q2.regionFrontier('water'), { cycle: 0, layer: 1 })
q2.load({ explore: { sky: { cycle: 0, layer: 9, digs: 0 }, water: 'x' } })
assert.deepStrictEqual(q2.state.explore.sky, { cycle: 0, layer: 0, digs: 0 }, '壞掉的探路進度從頭開始')

// 兌換：多的收藏品換點數（每種留 1 個），點數換材料、裝備、經驗
const z = new Rpg({ random, now: () => 1 })
z.setActive('crab')
assert.strictEqual(z.tradeIn().ok, false, '沒有多的不能換')
const [t0, t1, t2, t3] = D.MAPS.land[0].treasures
const hardT = D.MAPS.land[0].hard
Object.assign(z.state.collection, { [t0.id]: 5, [t1.id]: 1, [t2.id]: 3, [t3.id]: 2, [hardT.id]: 2 })
const pv = z.tradeInPreview()
assert.strictEqual(pv.count, 4 + 2 + 1 + 1)
assert.strictEqual(pv.points, 4 * 1 + 2 * 5 + 1 * 15 + 1 * 15, '照稀有度算點數，困難限定算傳說')
const done = z.completedLayers('land')
assert.strictEqual(z.tradeIn().points, pv.points)
assert.strictEqual(z.state.points, pv.points)
assert(Object.values(z.state.collection).every((n) => n === 1), '每種留 1 個')
assert.strictEqual(z.completedLayers('land'), done, '換掉多的不影響圖鑑')
assert.strictEqual(z.tradeInPreview().count, 0)
// 材料
const p0 = z.state.points
assert.strictEqual(z.buyMaterial('sky', 'rare', 1).ok, true)
assert.strictEqual(z.state.materials.windgem, 1, '別張地圖的稀有材料也換得到')
assert.strictEqual(z.state.points, p0 - 10)
assert.strictEqual(z.buyMaterial('sky', 'rare', 10).ok, false, '點數不夠')
assert.strictEqual(z.state.points, p0 - 10, '失敗不扣點')
assert.strictEqual(z.buyMaterial('moon', 'rare', 1).ok, false)
assert.strictEqual(z.buyMaterial('sky', 'rare', 3).ok, false, '只能換 1 份或 10 份')
// 裝備：那隻的地圖最遠那一層，直接放進背包，不會被自動分解
z.state.points = 1000
z.setSetting('autoSalvage', 'rare')
z.state.mascots.bear.prog.maxLayer = 3
const g = z.buyGear('pangolin', 'armor', 1)
assert.strictEqual(g.ok, true)
const bought = z.state.bag.find((it) => it.id === g.item)
assert(bought, '換到的放進背包，不被自動分解')
assert.strictEqual(bought.owner, 'pangolin')
assert.strictEqual(bought.layer, 3, '同地圖夥伴到過最遠的那一層')
assert.strictEqual(bought.rarity, 1)
assert.strictEqual(z.state.points, 1000 - 20)
const acc = z.buyGear('dolphin', 'acc', 3)
assert.strictEqual(z.state.bag.find((it) => it.id === acc.item).region, 'water')
assert.strictEqual(z.buyGear('crab', 'weapon', 0).ok, false, '普通的不能換')
assert.strictEqual(z.buyGear('__proto__', 'weapon', 1).ok, false)
z.state.bag.length = D.BAG_SIZE
const pFull = z.state.points
assert.strictEqual(z.buyGear('crab', 'weapon', 1).ok, false, '背包滿了不能換')
assert.strictEqual(z.state.points, pFull)
// 經驗
const bExp = z.state.mascots.bird.exp
assert.strictEqual(z.buyExp('bird').ok, true)
assert(z.state.mascots.bird.exp > bExp || z.state.mascots.bird.level > 1, '換到經驗')
z.state.mascots.bird.level = D.LEVEL_CAP
assert.strictEqual(z.buyExp('bird').ok, false, '到上限不能換')
// 存檔
const z2 = new Rpg({ random, now: () => 1 })
z2.load(JSON.parse(JSON.stringify(z.toJSON())))
assert.strictEqual(z2.state.points, z.state.points)
z2.load({ points: -5 })
assert.strictEqual(z2.state.points, 0, '壞掉的點數歸零')

// 成就與稱號
const h = new Rpg({ random, now: () => 123 })
h.setActive('crab')
assert.strictEqual(h.checkAchievements().length, 0, '剛開始沒有成就')
h.state.mascots.bear.kills = 60
h.state.mascots.crab.kills = 40
const pts0 = h.state.points
const got = h.checkAchievements()
assert.deepStrictEqual(got.map((e) => e.id), ['kill100'], '八隻加起來打倒 100 隻')
assert.strictEqual(h.state.achievements.kill100, 123)
assert.strictEqual(h.state.points, pts0 + D.ACHIEVEMENTS.find((a) => a.id === 'kill100').points, '送收藏點數')
assert.strictEqual(h.checkAchievements().length, 0, '同一個成就只拿一次')
assert(h.state.log.some((e) => e.kind === 'achieve'))
// 稱號：只能戴達成的
assert.strictEqual(h.setSetting('title', 'kill1000').ok, false)
assert.strictEqual(h.setSetting('title', 'kill100').ok, true)
assert.strictEqual(h.setSetting('title', 'none').ok, true)
assert.strictEqual(h.setSetting('title', 'toString').ok, false)
h.setSetting('title', 'kill100')
// 舊存檔：身上有 +10、傳說的裝備也算
h.state.bag.push({ ...victim, id: 777777, rarity: 3, plus: 10 })
const got2 = h.checkAchievements().map((e) => e.id)
assert(got2.includes('plus10') && got2.includes('legend1'), '用現在有的裝備補算')
// tick 也會檢查；兌換的點數算進「精打細算」
h.state.counters.pointsEarned = 999
h.state.collection[D.MAPS.sky[0].treasures[0].id] = 2
h.tradeIn()
assert(h.tick(5, 'idle').some((e) => e.type === 'achieve' && e.id === 'trade1000'))
// 存檔
const h2 = new Rpg({ random, now: () => 1 })
h2.load(JSON.parse(JSON.stringify(h.toJSON())))
assert.strictEqual(h2.state.settings.title, 'kill100')
assert(h2.state.achievements.plus10)
assert.strictEqual(h2.state.counters.pointsEarned, 1000)
h2.load({ settings: { title: 'kill1000' }, achievements: { kill100: 5, nope: 1 }, counters: { expeds: -3 } })
assert.strictEqual(h2.state.settings.title, 'auto', '沒達成的稱號改回自動')
assert.deepStrictEqual(Object.keys(h2.state.achievements), ['kill100'], '不認識的成就丟掉')
assert.strictEqual(h2.state.counters.expeds, 0)

// 能力值（STR、DEX、INT、LUK）
const F = require(path.join(__dirname, '..', 'src', 'main', 'rpg', 'formulas'))
const sumAp = (p) => F.AP_STATS.reduce((n, k) => n + p[k], 0)
const pt = new Rpg({ random, now: () => 1 })
pt.setActive('bear')
const pm = pt.mascot()
assert.deepStrictEqual(pm.ap, F.defaultAp('bear', 1), '新的存檔照 ★ 數給預設加法')
assert.strictEqual(sumAp(pm.ap), 8, 'Lv.1 有 8 點')
// 加 1 點就直接加數值，沒有乘法；四項平均加跟以前 ★★ 的成長一樣
const b0 = F.baseStats(10, { str: 0, dex: 0, int: 0, luk: 0 })
const b1 = F.baseStats(10, { str: 1, dex: 0, int: 0, luk: 0 })
assert(Math.abs(b1.atk - b0.atk - F.AP_GAIN.str.atk) < 1e-9, '力量 +1 → 攻擊直接加上去')
assert(Math.abs(b1.hp - b0.hp - F.AP_GAIN.str.hp) < 1e-9, '力量 +1 → 體力直接加上去')
const even = F.baseStats(60, { str: 61, dex: 61, int: 61, luk: 61 })
assert(Math.abs(even.atk - (10 + 2.2 * 59)) < 1e-9 && Math.abs(even.hp - (60 + 14 * 59)) < 1e-9, '平均加 = 以前的 ★★')
assert(Math.abs(even.def - (6 + 1.4 * 59)) < 1e-9 && Math.abs(even.spd - (10 + 59)) < 1e-9)
// 重新設定要花收藏點數（等級 × 10），點數不夠就不行
pt.state.points = 5
assert.strictEqual(pt.resetAp('clear').ok, false, '收藏點數不夠')
assert.deepStrictEqual(pm.ap, F.defaultAp('bear', 1), '沒重設成功，能力值不變')
pt.state.points = 25
assert.strictEqual(pt.resetAp('oops').ok, false, '不認識的方式不理')
assert.strictEqual(pt.resetAp('clear').ok, true)
assert.strictEqual(pt.state.points, 15, 'Lv.1 重設花 10 點')
assert.strictEqual(pt.apInfo().free, 8)
// 加點：按「確定」時一次送一整組；不能減、沒有單項上限、不能超過剩下的點數
assert.strictEqual(pt.addAp({ str: 6 }).ok, true)
assert.strictEqual(pm.ap.str, 6, '沒有單項上限，想加多少都可以')
assert.strictEqual(pt.addAp({ str: -1 }).ok, false, '不能減')
assert.strictEqual(pt.addAp({ nope: 1 }).ok, false, '不認識的能力值不理')
assert.strictEqual(pt.addAp({ dex: 0.5 }).ok, false, '不是整數不理')
assert.strictEqual(pt.addAp({}).ok, false, '沒加東西不理')
assert.strictEqual(pt.addAp('str').ok, false, '格式不對不理')
assert.strictEqual(pt.addAp({ dex: 2, int: 1 }).ok, false, '超過剩下的點數，整組都不加')
assert.strictEqual(pm.ap.dex + pm.ap.int, 0)
// 預覽：算加完的數值，但不會真的加
const apBefore = { ...pm.ap }
const stBefore = pt.stats()
const apPv = pt.previewAp({ dex: 1, int: 1 })
assert.strictEqual(apPv.ok, true)
assert(Math.abs(apPv.stats.def - stBefore.def - F.AP_GAIN.int.def) < 1e-9, '預覽：智力 +1 的防禦')
assert(Math.abs(apPv.stats.spd - stBefore.spd - F.AP_GAIN.dex.spd) < 1e-9, '預覽：敏捷 +1 的速度')
assert.deepStrictEqual(pm.ap, apBefore, '預覽不會改到能力值')
assert.strictEqual(pt.stats().def, stBefore.def, '預覽完數值照舊')
assert.strictEqual(pt.previewAp({ dex: 5 }).ok, false, '預覽超過剩下的點數不算')
assert.strictEqual(pt.previewAp({ dex: -1 }).ok, false)
assert.strictEqual(pt.addAp({ dex: 1, int: 1 }).ok, true)
assert.strictEqual(pt.apInfo().free, 0)
assert.strictEqual(pt.addAp({ luk: 1 }).ok, false, '點數用完了')
// 恢復預設也要花點數
assert.strictEqual(pt.resetAp('default').ok, true)
assert.deepStrictEqual(pm.ap, F.defaultAp('bear', 1))
assert.strictEqual(pt.state.points, 5)
pt.state.points = 100
pt.resetAp('clear')
pt.addAp({ str: 2, int: 2 })
// 升級：不會自動加，新的點數留著自己加
pt.gainExp(F.expNeed(1))
assert.strictEqual(pm.level, 2)
assert.strictEqual(pt.apInfo().free, 4 + 4, '升一級多 4 點，留著')
const hpBefore = pt.stats().maxHp
pt.addAp({ str: 1 })
assert(Math.abs(pt.stats().maxHp - hpBefore - F.AP_GAIN.str.hp) < 1e-9, '加了馬上生效')
pt.gainExp(1e7)
assert.strictEqual(pm.level, D.LEVEL_CAP)
assert.strictEqual(sumAp(pm.ap), 5, '升到滿等也不會自動加')
pt.addAp({ str: pt.apInfo().free })
assert.strictEqual(pm.ap.str, F.apTotal(D.LEVEL_CAP) - 2, '剩下的全部加到力量')
// 轉生回 Lv.1：照比例縮回 8 點
pt.rebirth()
assert.strictEqual(pm.level, 1)
assert.strictEqual(sumAp(pm.ap), 8)
assert(pm.ap.str >= 7 && pm.ap.dex === 0 && pm.ap.luk === 0, '比例跟轉生前差不多')
// 存檔：舊存檔沒有能力值就補預設、壞掉的也補預設、正常的照讀、開發中的舊格式丟掉
const pt3 = new Rpg({ random, now: () => 1 })
pt3.load({ mascots: { crab: { level: 30, points: { atk: 3 }, autoPoints: true }, bear: { level: 10, ap: { str: 'x' } }, bird: { level: 5, ap: { str: 8, dex: 2, int: 0, luk: 1 } } } })
assert.deepStrictEqual(pt3.state.mascots.crab.ap, F.defaultAp('crab', 30))
assert.strictEqual(pt3.state.mascots.crab.points, undefined)
assert.strictEqual(pt3.state.mascots.crab.autoPoints, undefined)
assert.deepStrictEqual(pt3.state.mascots.bear.ap, F.defaultAp('bear', 10))
assert.deepStrictEqual(pt3.state.mascots.bird.ap, { str: 8, dex: 2, int: 0, luk: 1 }, 'Lv.5 有 24 點，照讀')
pt3.load({ mascots: { salmon: { level: 1, ap: { str: 40, dex: 40, int: 40, luk: 0 } } } })
assert.strictEqual(sumAp(pt3.state.mascots.salmon.ap), 8, '改過的存檔點數太多會照比例縮回來')
console.log('能力值 OK')
// 關掉角色、地圖（設定的「造型包」分頁）
const hd = new Rpg({ random, now: () => 1 })
hd.setActive('crab')
hd.setHidden({ mascots: ['bird', 'spoonbill', 'bear', 'nope'], regions: ['sky', 'nope'] })
assert.deepStrictEqual(hd.visibleMascots(), D.MASCOT_ORDER.filter((id) => !['bird', 'spoonbill', 'bear'].includes(id)), '不認得的 id 不理')
assert.deepStrictEqual(hd.visibleRegions(), ['land', 'water'])
assert.deepStrictEqual(hd.view().visible.regions, ['land', 'water'])
assert.strictEqual(hd.startExpedition('bear', 1).ok, false, '藏起來的不能派探險')
hd.dispatchAll(1)
assert.strictEqual(hd.state.mascots.bear.exped, null, '一鍵派出去會跳過藏起來的')
assert(hd.state.mascots.turtle.exped, '看得到的照樣派')
// 探險中被藏起來：時間停住，打開之後接著走
hd.setHidden({})
assert.strictEqual(hd.startExpedition('bear', 1).ok, true)
const bearLeft = hd.state.mascots.bear.exped.left
hd.setHidden({ mascots: ['bear'] })
hd.tick(600, 'idle')
assert.strictEqual(hd.state.mascots.bear.exped.left, bearLeft, '藏起來的探險時間停住')
assert(hd.state.mascots.turtle.exped.left < 3600, '看得到的照樣走')
assert.strictEqual(hd.recallExpedition('bear').ok, false, '藏起來的不能叫回來')
hd.setHidden({})
hd.tick(600, 'idle')
assert(hd.state.mascots.bear.exped.left < bearLeft, '打開之後接著走')

// 存檔裡認不得的（造型包被拿掉）：原封不動留著，裝回來就回來
const gh = new Rpg({ random, now: () => 1 })
const ghostItem = (id, extra) => ({ id, kind: 'acc', owner: null, region: 'ghost', layer: 0, cycle: 0, power: 1, rarity: 1, name: '幽靈飾品', main: { stat: 'luck', value: 1 }, subs: [], plus: 0, ...extra })
gh.load({
  mascots: {
    crab: { level: 5, equip: { acc1: ghostItem(901) } },
    'pack:hero': { level: 12, kills: 7, whatever: { a: 1 } },
  },
  bag: [ghostItem(902), ghostItem(903, { kind: 'weapon', owner: 'pack:hero' })],
  pending: [ghostItem(904)],
  explore: { ghost: { cycle: 1, layer: 2, digs: 3 } },
  materials: { ghostmat: 5 },
  collection: { 'ghost-tr': 2 },
  nextId: 1000,
})
assert.strictEqual(gh.state.mascots.crab.equip.acc1, null, '穿著認不得的裝備：先脫下來收著')
assert.deepStrictEqual(gh.state.stash.map((x) => x.id).sort(), [901, 902, 903, 904], '認不得的裝備都收進 stash')
assert.strictEqual(gh.state.bag.length, 0)
assert.deepStrictEqual(gh.state.mascots['pack:hero'], { level: 12, kills: 7, whatever: { a: 1 } }, '認不得的角色原封不動')
assert.deepStrictEqual(gh.state.explore.ghost, { cycle: 1, layer: 2, digs: 3 })
assert.strictEqual(gh.state.materials.ghostmat, 5)
assert.strictEqual(gh.state.collection['ghost-tr'], 2)
assert.deepStrictEqual(gh.view().visible.mascots, D.MASCOT_ORDER, '認不得的角色不會出現在清單')
gh.tick(60, 'active') // 跑一下也不會壞
// 存起來再讀（造型包還是沒裝）：照樣留著
const ghSave = JSON.parse(JSON.stringify(gh.toJSON()))
assert.strictEqual(ghSave.stash.length, 4)
assert(ghSave.mascots['pack:hero'])
// 造型包裝回來（這裡假裝 ghost 地圖又認得了）：裝備放回背包，屬於還不認得的角色的照樣收著
D.REGIONS.ghost = { id: 'ghost', name: '幽靈地圖', mascots: [] }
try {
  const gh2 = new Rpg({ random, now: () => 1 })
  gh2.load(ghSave)
  assert.deepStrictEqual(gh2.state.bag.map((x) => x.id).sort(), [901, 902, 904], '認得了就放回背包')
  assert.deepStrictEqual(gh2.state.stash.map((x) => x.id), [903], '主人還認不得的照樣收著')
} finally {
  delete D.REGIONS.ghost
}
// 認得了但背包、暫存區都滿：放不下的繼續收著，不會超過暫存區的上限
D.REGIONS.ghost = { id: 'ghost', name: '幽靈地圖', mascots: [] }
try {
  const full = JSON.parse(JSON.stringify(ghSave))
  const filler = (id) => ({ id, kind: 'acc', owner: null, region: 'sky', layer: 0, cycle: 0, power: 1, rarity: 0, name: '填', main: { stat: 'luck', value: 1 }, subs: [], plus: 0 })
  full.bag = Array.from({ length: D.BAG_SIZE }, (_, i) => filler(2000 + i))
  full.pending = Array.from({ length: D.PENDING_SIZE - 1 }, (_, i) => filler(3000 + i))
  const gh3 = new Rpg({ random, now: () => 1 })
  gh3.load(full)
  assert.strictEqual(gh3.state.bag.length, D.BAG_SIZE)
  assert.strictEqual(gh3.state.pending.length, D.PENDING_SIZE, '暫存區放到滿為止')
  assert.strictEqual(gh3.state.stash.length, 3, '放不下的繼續收著（3 件認得的 + 1 件主人還認不得的 - 放進暫存區的 1 件）')
} finally {
  delete D.REGIONS.ghost
}
console.log('關掉角色、地圖、認不得的存檔 OK')
console.log('全部通過')
