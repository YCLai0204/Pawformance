'use strict'
// 造型包的檢查和引擎（讀取、壞掉的造型包擋下來、造型包的地圖能打能探險能存檔）：node scripts/skin-test.js
// 會先用 scripts/skin-sample.js 產生替代圖測試包到 .tmp/skin-test/
const path = require('path')
const fs = require('fs')
const assert = require('assert')
const { execFileSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const TMP = path.join(ROOT, '.tmp', 'skin-test')
const S = require(path.join(ROOT, 'src', 'main', 'skins'))
const D = require(path.join(ROOT, 'src', 'renderer', 'rpg-data'))
const { Rpg } = require(path.join(ROOT, 'src', 'main', 'rpg', 'engine'))
const F = require(path.join(ROOT, 'src', 'main', 'rpg', 'formulas'))

fs.rmSync(TMP, { recursive: true, force: true })
const sample = path.join(TMP, 'src', 'sample')
execFileSync(process.execPath, [path.join(__dirname, 'skin-sample.js'), sample], { stdio: 'ignore' })

// ---------------------------------------------------------------- 檢查

const good = S.validatePack(sample)
assert(good.ok, `替代圖測試包要通過：${good.errors.join('；')}`)
assert(good.pack.maps.some((m) => m.id === 'sample:island'), 'id 加上造型包的名字')
assert.strictEqual(good.pack.characters[0].map, 'sample:island')
assert.strictEqual(good.pack.characters[0].move, 'walk')
// 替代圖測試包要涵蓋的情況（skin-sample.js 開頭的清單）
const pc = Object.fromEntries(good.pack.characters.map((c) => [c.id, c]))
assert.strictEqual(pc['sample:bird'].move, 'fly', 'move 沒寫、有 fly 動作就是飛的')
assert.strictEqual(pc['sample:fish'].move, 'swim')
assert.strictEqual(pc['sample:fish'].aquatic, true, '魚一直待在水裡')
assert.strictEqual(pc['sample:bird'].aquatic, false, '沒寫 aquatic 就是 false')
assert(!pc['sample:fish'].anims.attack && !pc['sample:fish'].anims.hit, '有沒有攻擊、被打動作的角色')
assert(pc['sample:swordsman'].anims.run && pc['sample:swordsman'].anims.climb, '有跑步、爬牆的角色')
assert(good.pack.sheets.slimeleft.faceLeft && good.pack.sheets.slimeleft.anchorY === 6, '有面向左、腳底有空白的圖')
const slime = good.pack.maps.find((m) => m.id === 'sample:island').layers[0].enemies[0]
assert.deepStrictEqual(slime.anims.idle.frames, [0, 1, 2, 1], 'frames 列格子')
assert.deepStrictEqual(slime.anims.attack.delays, [150, 80, 250], '每格不一樣長')
assert(slime.anims.attack, '有攻擊動作的怪物')
const idleOnly = good.pack.maps.find((m) => m.id === 'sample:island').layers[1].enemies[2]
assert.deepStrictEqual(Object.keys(idleOnly.anims), ['idle'], '只有站著動作的怪物')
const sea = good.pack.maps.find((m) => m.id === 'sample:sea')
assert(sea.base === 'water' && !sea.colors && !sea.accIcons && !sea.materials.common.icon, '什麼都沒給的地圖')
assert(sea.layers[0].treasures[0].icon && !sea.layers[0].treasures[3].icon, '一半收藏品沒給圖示')
assert(!pc['sample:fish'].weapon.icons, '裝備沒給圖示')
// 好幾個版本（清單）：第一個是主要的，其他的在 alts
const swAttack = pc['sample:swordsman'].anims.attack
assert(swAttack.frames && swAttack.alts && swAttack.alts.length === 1, '劍士的攻擊有兩個版本')
assert.deepStrictEqual(swAttack.alts[0].frames, [8, 7, 6])
assert(pc['sample:swordsman'].anims.idle.alts, '劍士的站著有兩個版本')
assert(slime.anims.attack.alts && slime.anims.attack.alts[0].delays, '怪物的攻擊也可以有好幾個版本')

/** 複製一份測試包，改 pack.json 之後檢查，回傳錯誤訊息。 */
function broken(name, edit, extra) {
  const dir = path.join(TMP, 'src', name)
  fs.cpSync(sample, dir, { recursive: true })
  const p = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'))
  edit(p, dir)
  fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(p))
  if (extra) extra(dir)
  const r = S.validatePack(dir)
  return r
}
const fails = (name, edit, word, extra) => {
  const r = broken(name, edit, extra)
  assert(!r.ok, `${name}：應該擋下來`)
  assert(r.errors.some((e) => e.includes(word)), `${name}：錯誤訊息要提到「${word}」，實際是 ${r.errors.join('；')}`)
}
fails('bad-id', (p) => { p.id = 'Bad ID!' }, 'id')
fails('format', (p) => { p.format = 2 }, 'format')
fails('escape', (p) => { p.sheets.icons.file = '../../../secret.png' }, '資料夾裡面')
fails('absolute', (p) => { p.sheets.icons.file = 'C:\\Windows\\win.ini' }, '資料夾裡面')
fails('not-png', (p) => { p.sheets.icons.file = 'pack.json' }, 'PNG')
fails('fake-png', (p) => { p.sheets.icons.file = 'images/fake.png' }, '不是 PNG', (dir) => fs.writeFileSync(path.join(dir, 'images', 'fake.png'), 'hello'))
fails('no-idle', (p) => { delete p.characters[0].anims.idle }, 'idle')
fails('bad-frame', (p) => { p.characters[0].anims.walk.from = 999 }, '格子編號')
fails('missing-sheet', (p) => { p.maps[0].layers[0].enemies[0].anims.idle.sheet = 'nope' }, 'nope')
// 層數 3～10、每層收藏品 1～4 個
fails('two-layers', (p) => { p.maps[0].layers.splice(2) }, '3～10 個')
fails('eleven-layers', (p) => { while (p.maps[0].layers.length < 11) p.maps[0].layers.push(p.maps[0].layers[0]) }, '3～10 個')
fails('no-treasures', (p) => { p.maps[0].layers[1].treasures = [] }, '1～4 個')
fails('five-treasures', (p) => { p.maps[0].layers[1].treasures.push(p.maps[0].layers[1].treasures[0]) }, '1～4 個')
fails('bad-rarity', (p) => { p.maps[0].layers[1].treasures[0].rarity = 'mythic' }, 'rarity')
{
  const three = broken('three-layers', (p) => { p.maps[0].layers.splice(3) })
  assert(three.ok, `3 層可以：${three.errors.join('；')}`)
  const four = broken('four-layers', (p) => { p.maps[0].layers.splice(4) })
  assert(four.ok && four.pack.maps[0].layers.length === 4, '4 層可以')
  // 收藏品少於 4 個：沒寫 rarity 照順序，寫了照寫的（數字或英文都可以）；困難限定的固定是傳說
  const few = broken('two-treasures', (p) => {
    const L = p.maps[0].layers[1]
    L.treasures = [L.treasures[0], { ...L.treasures[1], rarity: 'legendary' }]
    p.maps[0].layers[2].treasures = [{ ...p.maps[0].layers[2].treasures[0], rarity: 2 }]
  })
  assert(few.ok, `收藏品 1～2 個可以：${few.errors.join('；')}`)
  assert.deepStrictEqual(few.pack.maps[0].layers[1].treasures.map((t) => t.rarity), [0, 3])
  assert.deepStrictEqual(few.pack.maps[0].layers[2].treasures.map((t) => t.rarity), [2])
  assert.deepStrictEqual(good.pack.maps[0].layers[0].treasures.map((t) => t.rarity), [0, 1, 2, 3], '沒寫的照順序')
  const hard = good.pack.maps[0].layers.find((L) => L.hard)
  assert(!hard || hard.hard.rarity === 3, '困難限定的是傳說')
}
fails('dup-enemy', (p) => { p.maps[0].layers[1].enemies[0].id = p.maps[0].layers[0].enemies[0].id }, '重複')
fails('bad-base', (p) => { p.maps[0].base = 'space' }, 'sky')
fails('bad-map', (p) => { p.characters[0].map = 'nowhere' }, 'nowhere')
fails('long-name', (p) => { p.maps[0].name = '很'.repeat(50) }, '太長')
fails('fly-no-anim', (p) => { p.characters[0].move = 'fly' }, 'fly')
fails('bad-aquatic', (p) => { p.characters[3].aquatic = 'yes' }, 'aquatic')
fails('walk-aquatic', (p) => { p.characters[0].aquatic = true }, 'aquatic')
fails('bad-delays', (p) => { p.characters[0].anims.walk.delays = [100, 100] }, 'delays')
fails('tiny-delay', (p) => { p.characters[1].anims.idle.delays = [1, 100] }, 'delays')
fails('empty-variants', (p) => { p.characters[0].anims.walk = [] }, '版本')
fails('too-many-variants', (p) => { p.characters[0].anims.walk = Array(9).fill(p.characters[0].anims.walk) }, '版本')
fails('bad-variant', (p) => { p.characters[0].anims.walk = [p.characters[0].anims.walk, { sheet: 'nope' }] }, 'walk[1]')
fails('bad-ap', (p) => { p.characters[0].ap = { str: -1 } }, 'ap')
fails('float-ap', (p) => { p.characters[0].ap = { str: 2.5, dex: 5.5 } }, 'ap')
// ap 是 Lv.1 的 8 點怎麼分：加起來剛好 8 照寫的；舊的比重照比例換成 8 點（不提醒）；都是 0 就平均
{
  const r = broken('ap-weights', (p) => { p.characters[0].ap = { str: 100, dex: 50, int: 0, luk: 0 } })
  assert(r.ok && !r.warnings.some((w) => w.includes('.ap')), 'ap 舊的比重：照比例換，不提醒')
  assert.deepStrictEqual(r.pack.characters[0].ap, { str: 5, dex: 3, int: 0, luk: 0 })
  const z = broken('ap-zero', (p) => { p.characters[0].ap = { str: 0 } })
  assert(z.ok && z.pack.characters[0].ap === null, 'ap 都是 0：平均')
}
for (const w of [{ str: 3, dex: 1, int: 2, luk: 1 }, { str: 1, dex: 1, int: 1, luk: 1 }, { str: 9, dex: 9, int: 9, luk: 1 }]) {
  const a = S.apToStart(w)
  assert.strictEqual(a.str + a.dex + a.int + a.luk, S.AP_START, `換成 8 點：${JSON.stringify(w)}`)
}
fails('not-json', () => {}, '讀不懂', (dir) => fs.writeFileSync(path.join(dir, 'pack.json'), '{ oops'))
fails('big-json', () => {}, '太大', (dir) => fs.writeFileSync(path.join(dir, 'pack.json'), ' '.repeat(1024 * 1024 + 10)))
// 資料夾裡的捷徑（junction）指到外面：圖片不能透過它讀到造型包外面的檔案
const outside = path.join(TMP, 'outside')
fs.mkdirSync(outside, { recursive: true })
fs.copyFileSync(path.join(sample, 'images', 'items', 'icons.png'), path.join(outside, 'icons.png'))
fails('junction', (p) => { p.sheets.icons.file = 'link/icons.png' }, '捷徑', (dir) => fs.symlinkSync(outside, path.join(dir, 'link'), 'junction'))
// 不認得的動作只是警告，不會擋下來
const warn = broken('extra-anim', (p) => { p.characters[0].anims.dance = p.characters[0].anims.idle })
assert(warn.ok && warn.warnings.some((w) => w.includes('dance')), '不認得的動作只警告')
// 文字裡的控制字元拿掉
const ctrl = broken('ctrl', (p) => { p.name = '測試\u0007包' })
assert(ctrl.ok && ctrl.pack.name === '測試包')
// 挑版本（skin-art.js 在瀏覽器裡跑，這裡給它一個假的 window）
global.window = {}
require(path.join(ROOT, 'src', 'renderer', 'skin-art.js'))
const SA = global.window.SkinArt
const twoAttacks = { frames: [0, 1, 2], fps: 10, alts: [{ frames: [5, 6], fps: 10 }] }
const picked = new Set()
for (let seed = 0; seed < 40; seed++) picked.add(SA.variant(twoAttacks, 0.05, true, seed).anim.frames[0])
assert.deepStrictEqual([...picked].sort(), [0, 5], '一次性的動作照 seed 挑，兩個版本都挑得到')
assert.strictEqual(SA.variant(twoAttacks, 0.05, true, 3).anim, SA.variant(twoAttacks, 0.25, true, 3).anim, '同一次出手中途不換版本')
const loopPicks = new Set()
for (let t = 0; t < 30; t += 0.3) loopPicks.add(SA.variant(twoAttacks, t, false).anim.frames[0])
assert.strictEqual(loopPicks.size, 2, '一直循環的動作每播完一輪換一次，兩個版本都會輪到')
const single = { frames: [0], fps: 8 }
assert.strictEqual(SA.variant(single, 1, true, 5).anim, single, '只有一個版本就是它')
console.log('檢查 OK')

// ---------------------------------------------------------------- 背景圖

/** 做一個只有檔頭的 JPG（讀大小用不到圖片資料）：前面放一段大的 APP1（像 EXIF）、霍夫曼表、填充用的 0xFF，再來才是 SOF。 */
function fakeJpg(w, h, sof = 0xc0) {
  const seg = (m, body) => Buffer.concat([Buffer.from([0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255]), body])
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'binary')),
    seg(0xe1, Buffer.alloc(5000, 7)),
    seg(0xc4, Buffer.alloc(20, 1)),
    Buffer.from([0xff]),
    seg(sof, Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])),
    seg(0xda, Buffer.alloc(10)),
    Buffer.from([0xff, 0xd9]),
  ])
}
{
  const f = path.join(TMP, 'size.jpg')
  fs.writeFileSync(f, fakeJpg(1440, 420))
  assert.deepStrictEqual(S.jpgSize(f), { w: 1440, h: 420 }, 'JPG 的大小：跳過 APP1、霍夫曼表、填充')
  fs.writeFileSync(f, fakeJpg(800, 600, 0xc2))
  assert.deepStrictEqual(S.imageSize(f), { w: 800, h: 600, type: 'jpg' }, '漸進式 JPG（SOF2）也讀得到')
  fs.writeFileSync(f, fakeJpg(800, 600).subarray(0, 300))
  assert.strictEqual(S.jpgSize(f), null, '檔案斷在一半：讀不到就是 null')
  fs.writeFileSync(f, 'hello')
  assert.strictEqual(S.imageSize(f), null)
  assert.deepStrictEqual(S.imageSize(path.join(sample, 'images', 'backgrounds', 'island.png')), { w: 1440, h: 420, type: 'png' })
}
const island = good.pack.maps.find((m) => m.id === 'sample:island')
assert.deepStrictEqual(island.background, { file: path.join('images', 'backgrounds', 'island.png'), crop: null, w: 1440, h: 420 }, '地圖預設的背景')
assert.deepStrictEqual(island.layers[2].background.crop, [140, 300, 720, 210], '這一層換別張、框一塊')
assert(island.layers[3].background && !island.layers[3].background.crop, '同一張不框')
assert.strictEqual(island.layers[0].background, null, '沒寫的層用地圖預設的（rpg-data 的 layerBackground 處理）')
assert.strictEqual(sea.background, null, '沒有背景的地圖')
assert.deepStrictEqual(good.pack.backgrounds.sort(), [path.join('images', 'backgrounds', 'cave.png'), path.join('images', 'backgrounds', 'island.png')], '用到的背景圖登記起來')
{
  const jpg = broken('bg-jpg', (p) => {
    p.maps[1].layers[0].background = { file: 'images/backgrounds/photo.jpeg', crop: [0, 0, 1440, 420] }
  }, (dir) => fs.writeFileSync(path.join(dir, 'images', 'backgrounds', 'photo.jpeg'), fakeJpg(1440, 420)))
  assert(jpg.ok, `JPG 的背景可以：${jpg.errors.join('；')}`)
  assert.strictEqual(jpg.pack.maps[1].layers[0].background.w, 1440)
}
fails('bg-escape', (p) => { p.maps[1].background = '../../outside.png' }, '資料夾裡面')
fails('bg-missing', (p) => { p.maps[1].layers[1].background = 'images/backgrounds/nope.png' }, '找不到')
fails('bg-gif', (p) => { p.maps[1].background = 'images/backgrounds/a.gif' }, 'PNG 和 JPG', (dir) => fs.writeFileSync(path.join(dir, 'images', 'backgrounds', 'a.gif'), 'GIF89a'))
fails('bg-fake', (p) => { p.maps[1].background = 'images/backgrounds/fake.jpg' }, '不是 PNG 或 JPG', (dir) => fs.writeFileSync(path.join(dir, 'images', 'backgrounds', 'fake.jpg'), 'hello'))
fails('bg-type', (p) => { p.maps[1].background = 3 }, '路徑')
fails('bg-no-file', (p) => { p.maps[1].background = { crop: [0, 0, 720, 210] } }, '路徑')
fails('bg-crop-out', (p) => { p.maps[1].layers[2].background.crop = [800, 300, 720, 210] }, '1000×800')
fails('bg-crop-shape', (p) => { p.maps[1].layers[2].background.crop = [0, 0, 720] }, '4 個整數')
fails('bg-crop-zero', (p) => { p.maps[1].layers[2].background.crop = [0, 0, 0, 210] }, '4 個整數')
fails('sheet-jpg', (p) => { p.sheets.icons.file = 'images/backgrounds/x.jpg' }, '目前只支援 PNG', (dir) => fs.writeFileSync(path.join(dir, 'images', 'backgrounds', 'x.jpg'), fakeJpg(64, 64)))
{
  const raw = JSON.parse(fs.readFileSync(path.join(sample, 'pack.json'), 'utf8'))
  raw.maps[1].layers[2].background.crop = [999, 0, 720, 210]
  raw.maps[1].layers[4].background = { file: 'nope.png' }
  const r = S.validatePack(sample, { raw, paths: true })
  assert(r.problems.some((x) => x.path === 'maps[1].layers[2].background.crop'), 'crop 不對：標在 crop 那一欄')
  assert(r.problems.some((x) => x.path === 'maps[1].layers[4].background.file'), '找不到圖：標在 file 那一欄')
}
console.log('背景圖 OK')

// ---------------------------------------------------------------- 匯入、列表、刪除

const userData = path.join(TMP, 'userData')
const imp = S.importPack(sample, userData)
assert(imp.ok && imp.id === 'sample' && !imp.replaced)
assert(fs.existsSync(path.join(userData, 'skins', 'sample', 'images', 'items', 'icons.png')))
const imp2 = S.importPack(sample, userData)
assert(imp2.ok && imp2.replaced, '同一個 id 再匯入一次是換掉')
const badImp = S.importPack(path.join(TMP, 'src', 'escape'), userData)
assert(!badImp.ok && !fs.existsSync(path.join(userData, 'skins', 'escape')), '有問題的不會被複製進來')
let loaded = S.loadPacks(userData)
assert.strictEqual(loaded.packs.length, 1)
assert(loaded.list[0].ok && loaded.list[0].enabled)
assert.strictEqual(S.loadPacks(userData, ['sample']).packs.length, 0, '停用的不載入')
const url = S.sheetDataUrl(userData, loaded.packs, 'sample', 'icons')
assert(url && url.startsWith('data:image/png;base64,'))
assert.strictEqual(S.sheetDataUrl(userData, loaded.packs, 'sample', '../pack'), null, '只給登記過的圖')
assert.strictEqual(S.sheetDataUrl(userData, loaded.packs, 'nope', 'icons'), null)
// 載入之後有人在資料夾裡放捷徑換掉圖：也讀不到外面的
const sneaky = JSON.parse(JSON.stringify(loaded.packs))
sneaky[0].sheets.icons.file = 'link/icons.png'
fs.symlinkSync(outside, path.join(userData, 'skins', 'sample', 'link'), 'junction')
assert.strictEqual(S.sheetDataUrl(userData, sneaky, 'sample', 'icons'), null, '透過捷徑的圖讀不到')
fs.unlinkSync(path.join(userData, 'skins', 'sample', 'link'))
// 背景圖：只給 pack.json 用到的圖，照內容給 PNG 或 JPG 的 data URL
const bgFile = path.join('images', 'backgrounds', 'island.png')
assert(S.backgroundDataUrl(userData, loaded.packs, 'sample', bgFile).startsWith('data:image/png;base64,'))
assert.strictEqual(S.backgroundDataUrl(userData, loaded.packs, 'sample', 'pack.json'), null, '沒登記的檔案不給')
assert.strictEqual(S.backgroundDataUrl(userData, loaded.packs, 'sample', path.join('images', 'items', 'icons.png')), null, 'sheet 的圖不從這裡給')
assert.strictEqual(S.backgroundDataUrl(userData, loaded.packs, 'nope', bgFile), null)
{
  const ud = path.join(TMP, 'userData-jpg')
  assert(S.importPack(path.join(TMP, 'src', 'bg-jpg'), ud).ok)
  const p = S.loadPacks(ud).packs
  assert(S.backgroundDataUrl(ud, p, 'sample', path.join('images', 'backgrounds', 'photo.jpeg')).startsWith('data:image/jpeg;base64,'), 'JPG 給 image/jpeg')
}
assert.strictEqual(S.removePack('../..', userData), false, '名字不合法的不刪')
console.log('匯入 OK')

// ---------------------------------------------------------------- zip（.pawpack 的內容）

const Z = require(path.join(ROOT, 'src', 'main', 'zip'))
const ZL = { files: S.LIMITS.files, bytes: S.LIMITS.packBytes }
const unzipTo = (buf, name) => {
  const dir = path.join(TMP, 'unzip', name)
  fs.rmSync(dir, { recursive: true, force: true })
  return { dir, files: Z.extractZip(buf, dir, ZL) }
}
const zipFails = (buf, word, msg) => assert.throws(() => unzipTo(buf, 'bad'), (e) => e instanceof Z.ZipError && e.message.includes(word), msg)
const one = (name, data = Buffer.from('x')) => Z.createZip([{ name, data }])
// 改 zip 裡第一個檔案的欄位（local 檔頭在最前面，central 目錄的位置寫在最後的 22 bytes 裡）
const patch = (buf, fn) => {
  const b = Buffer.from(buf)
  fn(b, 0, b.readUInt32LE(b.length - 22 + 16), b.length - 22)
  return b
}
{
  // 自己寫自己讀：整個替代圖測試包，內容一模一樣、檢查通過
  const files = Z.folderEntries(sample)
  const buf = Z.createZip(files)
  const { dir, files: out } = unzipTo(buf, 'roundtrip')
  assert.strictEqual(out.length, files.length)
  for (const f of files) assert(fs.readFileSync(path.join(dir, ...f.name.split('/'))).equals(f.data), `${f.name} 內容一樣`)
  assert(S.validatePack(dir).ok, '解開的造型包檢查通過')
  const ent = Z.listZip(buf)
  assert.strictEqual(ent.find((e) => e.name.endsWith('.png')).method, 0, 'PNG 直接存')
  assert.strictEqual(ent.find((e) => e.name === 'pack.json').method, 8, 'pack.json 有壓縮')
  // 中文檔名（標 UTF-8）
  assert.strictEqual(fs.readFileSync(path.join(unzipTo(one('說明/說明.md', Buffer.from('哈囉')), 'cn').dir, '說明', '說明.md'), 'utf8'), '哈囉')
  // Big5 檔名（Windows 舊版的壓縮，沒標 UTF-8）：「說明」的 Big5 是 BB A1 A9 FA
  const b5 = patch(one('xxxx.md'), (b, local, central) => {
    for (const [at, flagAt] of [[local + 30, local + 6], [central + 46, central + 8]]) {
      Buffer.from([0xbb, 0xa1, 0xa9, 0xfa]).copy(b, at)
      b.writeUInt16LE(0, flagAt)
    }
  })
  assert.deepStrictEqual(unzipTo(b5, 'big5').files, ['說明.md'], 'Big5 檔名')
  // 資料夾、Mac 多出來的 __MACOSX 略過；從 Unix 壓的捷徑略過
  const mixed = Z.createZip([{ name: 'folder/', data: Buffer.alloc(0) }, { name: 'folder/a.txt', data: Buffer.from('a') }, { name: '__MACOSX/._a.txt', data: Buffer.from('m') }])
  assert.deepStrictEqual(unzipTo(mixed, 'mixed').files, ['folder/a.txt'])
  const link = patch(one('link'), (b, local, central) => {
    b.writeUInt16LE(0x0314, central + 4)
    b.writeUInt32LE((0o120777 << 16) >>> 0, central + 38)
  })
  assert.deepStrictEqual(unzipTo(link, 'link').files, [], '捷徑略過')
}
// 壞的、不安全的：整個不要
zipFails(Buffer.from('not a zip at all, just some text that is long enough'), '不是 zip')
zipFails(one('../evil.txt'), '跑到外面')
zipFails(one('a/../../evil.txt'), '跑到外面')
zipFails(one('..\\evil.txt'), '跑到外面', '反斜線也算')
zipFails(one('/abs.txt'), '絕對路徑')
zipFails(one('C:/abs.txt'), '絕對路徑')
zipFails(one('con.txt'), '不能用')
zipFails(one('a?.txt'), '不能用')
zipFails(Z.createZip([{ name: 'A.txt', data: Buffer.from('1') }, { name: 'a.txt', data: Buffer.from('2') }]), '重複', '不分大小寫')
zipFails(Z.createZip([{ name: 'a', data: Buffer.from('1') }, { name: 'a/b', data: Buffer.from('2') }]), '重複', '同名的檔案和資料夾')
zipFails(Z.createZip(Array.from({ length: S.LIMITS.files + 1 }, (_, i) => ({ name: `f${i}.txt`, data: Buffer.from('x') }))), '太多')
{
  const big = Z.createZip([{ name: 'zeros.bin', data: Buffer.alloc(S.LIMITS.packBytes + 1024) }])
  assert(big.length < 200 * 1024, '一堆 0 壓起來很小')
  zipFails(big, '太大', '檔頭寫的大小超過')
  // 檔頭說謊（寫很小）：解到一半發現太大就停
  zipFails(patch(big, (b, local, central) => { b.writeUInt32LE(100, central + 24) }), '太大', '檔頭說謊')
}
zipFails(patch(one('a.txt'), (b, local, central) => { b.writeUInt16LE(0x0801, central + 8) }), '加密')
zipFails(patch(one('a.txt'), (b, local, central) => { b.writeUInt32LE(0x12345678, central + 16) }), '對不上', 'CRC 不對')
zipFails(patch(one('a.txt'), (b, local, central, end) => { b.writeUInt16LE(0xffff, end + 10) }), 'zip64')
zipFails(patch(one('a.txt', Buffer.alloc(1000, 65)), (b, local, central) => { b.writeUInt16LE(12, central + 10) }), '壓縮方式', 'bzip2 之類的不支援')
// Windows 內建的 PowerShell 壓縮、解壓縮（PowerShell 5.1 的 Compress-Archive 路徑用反斜線）
if (process.platform === 'win32') {
  // 有錯就停下來，錯誤訊息會出現在測試失敗的訊息裡（不然 PowerShell 的錯誤看不到）。
  // 明確載入 Windows 內建的那一份 Archive 模組：GitHub 的測試機器另外裝了新版，蓋過內建的，
  // 新版的 Expand-Archive 在 PowerShell 5.1 會出錯（找不到 3 個參數的 ExtractToDirectory），要測的是使用者電腦上的內建版
  const ps = (cmd) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$ErrorActionPreference = 'Stop'; Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Archive') -Force; ${cmd}`], { stdio: ['ignore', 'pipe', 'pipe'] })
  // 失敗時列出檢查到的問題和解出來的檔案，在 GitHub 的測試紀錄上才看得出是哪裡不一樣
  const why = (res, dir) => `${(res.errors || []).slice(0, 5).join('；')}
解出來的檔案：${Z.folderEntries(dir).map((f) => f.name).slice(0, 10).join(', ')}`
  const psZip = path.join(TMP, 'unzip', 'ps.zip')
  ps(`Compress-Archive -LiteralPath '${sample}' -DestinationPath '${psZip}' -Force`)
  const { dir, files } = unzipTo(fs.readFileSync(psZip), 'from-ps')
  assert(files.includes('sample/pack.json'), 'PowerShell 壓的會包一層資料夾')
  const fromPs = S.validatePack(path.join(dir, 'sample'))
  assert(fromPs.ok, `PowerShell 壓的解開後檢查通過：${why(fromPs, dir)}`)
  const ours = path.join(TMP, 'unzip', 'ours.zip')
  fs.writeFileSync(ours, Z.createZip(Z.folderEntries(sample)))
  const back = path.join(TMP, 'unzip', 'to-ps')
  ps(`Expand-Archive -LiteralPath '${ours}' -DestinationPath '${back}' -Force`)
  const toPs = S.validatePack(back)
  assert(toPs.ok, `我們壓的 PowerShell 解得開：${why(toPs, back)}`)
  // PowerShell 壓的（包一層資料夾）直接匯入
  const udPs = path.join(TMP, 'userData-ps')
  const r = S.importPackPath(psZip, udPs)
  assert(r.ok && r.id === 'sample', `包一層資料夾的 zip 能匯入：${(r.errors || []).join('；')}`)
}
// 匯出成 .pawpack、再匯入（造型包視窗的「匯出」和「匯入造型包」）
{
  const file = path.join(TMP, 'unzip', `sample${S.PACK_EXT}`)
  const ex = S.exportPackFile('sample', userData, file)
  assert(ex.ok && fs.existsSync(file) && !fs.existsSync(`${file}.tmp-${process.pid}`), '匯出成一個檔案、沒留暫存檔')
  assert(Z.listZip(fs.readFileSync(file)).some((e) => e.name === 'pack.json'), 'pack.json 在最外層')
  assert(!S.exportPackFile('../x', userData, file).ok && !S.exportPackFile('nope', userData, file).ok, 'id 不對、沒裝的不匯出')
  const ud = path.join(TMP, 'userData-file')
  const r = S.importPackPath(file, ud)
  assert(r.ok && r.id === 'sample' && !r.replaced, `.pawpack 匯入：${(r.errors || []).join('；')}`)
  const a = Z.folderEntries(path.join(userData, 'skins', 'sample'))
  const b = Z.folderEntries(path.join(ud, 'skins', 'sample'))
  assert.deepStrictEqual(b.map((f) => f.name).sort(), a.map((f) => f.name).sort(), '匯入後檔案一樣')
  for (const f of a) assert(b.find((x) => x.name === f.name).data.equals(f.data), `${f.name} 內容一樣`)
  assert.strictEqual(S.loadPacks(ud).packs.length, 1, '匯入的讀得到')
  assert(S.importPackPath(file, ud).replaced, '再匯入一次是換掉')
  // .zip、pack.json、資料夾也可以
  const asZip = path.join(TMP, 'unzip', 'sample.zip')
  fs.copyFileSync(file, asZip)
  assert(S.importPackPath(asZip, path.join(TMP, 'userData-zip')).ok, '.zip 也收')
  assert(S.importPackPath(path.join(sample, 'pack.json'), path.join(TMP, 'userData-json')).ok, '選 pack.json 是匯入那個資料夾')
  assert(S.importPackPath(sample, path.join(TMP, 'userData-dir')).ok, '拖整個資料夾進來')
  // 不行的：給清楚的原因，不留暫存資料夾
  const err = (p, word, msg) => {
    const res = S.importPackPath(p, ud)
    assert(!res.ok && res.errors.join('').includes(word), `${msg}：${(res.errors || []).join('；')}`)
  }
  err(path.join(TMP, 'unzip', 'nope.pawpack'), '找不到', '不存在')
  err('relative/x.pawpack', '找不到', '相對路徑')
  const txt = path.join(TMP, 'unzip', 'a.txt')
  fs.writeFileSync(txt, 'x')
  err(txt, '.pawpack', '副檔名不對')
  const noPack = path.join(TMP, 'unzip', 'nopack.pawpack')
  fs.writeFileSync(noPack, Z.createZip([{ name: 'a/readme.txt', data: Buffer.from('x') }, { name: 'b/readme.txt', data: Buffer.from('x') }]))
  err(noPack, 'pack.json', '找不到 pack.json')
  const evil = path.join(TMP, 'unzip', 'evil.pawpack')
  fs.writeFileSync(evil, one('../evil.txt'))
  err(evil, '打不開', '不安全的 zip')
  const broken = path.join(TMP, 'unzip', 'broken.pawpack')
  fs.writeFileSync(broken, fs.readFileSync(file).subarray(0, 2000))
  err(broken, '打不開', '下載到一半的')
  // 解開來是壞掉的造型包：照原本的檢查擋下來
  const bad = path.join(TMP, 'unzip', 'bad.pawpack')
  fs.writeFileSync(bad, Z.createZip([{ name: 'pack.json', data: Buffer.from('{"format":1,"id":"Bad Id"}') }]))
  assert(!S.importPackPath(bad, ud).ok, '檢查沒過的不匯入')
  assert(!fs.readdirSync(S.skinsDir(ud)).some((n) => n.startsWith('.')), '暫存資料夾都清掉了')
}
console.log('zip OK')

// ---------------------------------------------------------------- 引擎：造型包的地圖能打、能探險、能存檔

D.addPack(loaded.packs[0])
D.addPack(loaded.packs[0]) // 加兩次也不會重複
assert.strictEqual(D.REGION_ORDER.filter((r) => r === 'sample:island').length, 1)
assert.deepStrictEqual(D.REGIONS['sample:island'].mascots, ['sample:swordsman', 'sample:archer', 'sample:bird'])
// 每一層的背景：自己的，沒有就地圖預設的；原本的地圖、沒背景的造型包地圖是 null（照顏色畫）
assert.strictEqual(D.layerBackground('sample:island', 0).file, bgFile)
assert.strictEqual(D.layerBackground('sample:island', 0).pack, 'sample')
assert.deepStrictEqual(D.layerBackground('sample:island', 2).crop, [140, 300, 720, 210])
assert.strictEqual(D.layerBackground('sample:sea', 0), null)
assert.strictEqual(D.layerBackground('land', 0), null)
assert.deepStrictEqual(D.REGIONS['sample:sea'].mascots, ['sample:fish'])
let seed = 7
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
let clock = 0
const rpg = new Rpg({ random, now: () => clock })
rpg.setActive('sample:swordsman')
assert.strictEqual(rpg.region(), 'sample:island')
assert.deepStrictEqual(rpg.mascot().ap, { str: 4, dex: 1, int: 2, luk: 1 }, '造型包的角色 Lv.1 照 pack.json 的 ap')
{
  // 重新設定「照預設」：照 Lv.1 的比例把現在的點數全部分完（同原本的吉祥物）
  const d = F.defaultAp('sample:swordsman', 30)
  assert.strictEqual(d.str + d.dex + d.int + d.luk, F.apTotal(30), 'Lv.30 的點數全部分完')
  assert(d.str > d.int && d.int > d.dex, '照 4：1：2：1 的比例')
}
rpg.dispatchAll(8)
assert(rpg.state.mascots['sample:archer'].exped, '同地圖的造型包角色可以派探險')
let battles = 0
for (let t = 0; t < 30 * 3600; t += 5) {
  clock += 5000
  for (const e of rpg.tick(5, 'active')) if (e.type === 'battle') {
    battles++
    assert(e.battle.enemy.id.startsWith('sample:'), '打的是造型包的怪物')
  }
  const m = rpg.mascot()
  const free = F.apTotal(m.level) - F.AP_STATS.reduce((n, k) => n + m.ap[k], 0)
  if (free > 0) rpg.addAp({ str: free })
}
const s = rpg.state
assert(battles > 100, `30 小時要打很多場（${battles}）`)
assert(rpg.mascot().level > 10)
const packItems = [...s.bag, ...s.pending].filter((it) => it.region === 'sample:island')
assert(packItems.length > 0, '掉造型包地圖的裝備')
const excl = packItems.find((it) => it.owner === 'sample:swordsman')
if (excl) assert(['木劍', '鐵劍', '鋼劍', '秘銀劍', '黃金劍', '布衣', '皮甲', '鎖甲', '秘銀甲', '黃金甲'].includes(excl.name), `專屬裝備用造型包的名字（${excl.name}）`)
assert(Object.keys(s.collection).some((id) => id.startsWith('sample:')), '探險挖到造型包的收藏品')
assert(s.materials['sample:island:common'] > 0, '探險挖到造型包的材料')
const v = rpg.view()
assert(v.visible.regions.includes('sample:island') && v.visible.mascots.includes('sample:archer'))
// 存檔再讀
const saved = JSON.parse(JSON.stringify(rpg.toJSON()))
const rpg2 = new Rpg({ random, now: () => clock })
rpg2.load(saved)
rpg2.setActive('sample:swordsman')
assert.strictEqual(rpg2.mascot().level, rpg.mascot().level)
assert.strictEqual(rpg2.state.bag.length, s.bag.length)
// 第二張地圖（借水域）的角色也能打、能探險
const fish = new Rpg({ random, now: () => clock })
fish.setActive('sample:fish')
assert.strictEqual(fish.region(), 'sample:sea')
let fishBattles = 0
for (let t = 0; t < 5 * 3600; t += 5) for (const e of fish.tick(5, 'active')) if (e.type === 'battle') {
  fishBattles++
  assert(e.battle.enemy.id.startsWith('sample:sea') || e.battle.enemy.id.startsWith('sample:seaboss'), '打的是第二張地圖的怪物')
}
assert(fishBattles > 20)
console.log(`引擎 OK（打了 ${battles} 場，Lv.${rpg.mascot().level}，造型包裝備 ${packItems.length} 件，收藏 ${Object.keys(s.collection).filter((id) => id.startsWith('sample:')).length} 種）`)

// ---------------------------------------------------------------- 層數不是 5 的地圖（3～10 層）、收藏品不到 4 個

{
  // 10 層的造型包：第一張地圖的 5 層各複製兩份（id 加上第幾層），最後一層只有普通和傳說兩個收藏品、倒數第二層只有一個史詩
  const deep = broken('deep', (p) => {
    p.id = 'deep'
    const base = p.maps[0].layers
    const suffix = (o, k) => ({ ...o, id: `${o.id}-${k}` })
    p.maps[0].layers = Array.from({ length: 10 }, (_, k) => {
      const L = JSON.parse(JSON.stringify(base[k % 5]))
      L.name = `第 ${k + 1} 層`
      L.enemies = L.enemies.map((e) => suffix(e, k))
      L.boss = suffix(L.boss, k)
      L.treasures = L.treasures.map((t) => suffix(t, k))
      if (L.hard) L.hard = suffix(L.hard, k)
      return L
    })
    p.maps[0].layers[9].treasures = [p.maps[0].layers[9].treasures[0], { ...p.maps[0].layers[9].treasures[3], rarity: 'legendary' }]
    p.maps[0].layers[8].treasures = [{ ...p.maps[0].layers[8].treasures[2], rarity: 'epic' }]
  })
  assert(deep.ok, `10 層的造型包：${deep.errors.join('；')}`)
  D.addPack(deep.pack)
  const R = deep.pack.maps[0].id // 第一張地圖（改成 10 層的那張）
  const hero = deep.pack.characters.find((c) => c.map === R).id
  assert.strictEqual(D.layerCount(R), 10)
  // 等級：35 級平均分給 10 層，接得起來、不重疊
  let next = 1
  for (let i = 0; i < 10; i++) {
    const [lo, hi] = D.layerLevels(R, i)
    assert.strictEqual(lo, next, `第 ${i + 1} 層從 Lv.${next} 開始`)
    assert(hi >= lo)
    next = hi + 1
  }
  assert.strictEqual(next, 36, '最後一層到 Lv.35')
  // 原本的地圖（5 層）完全不變
  for (const r of ['sky', 'land', 'water']) for (let i = 0; i < 5; i++) {
    assert.deepStrictEqual(D.layerLevels(r, i), D.LAYER_LEVELS[i])
    assert.strictEqual(D.gearTier(r, i), i)
    assert.strictEqual(D.layerDepth(r, i), i)
  }
  // 裝備名字和圖示固定 5 個，照深度對過去
  assert.deepStrictEqual(Array.from({ length: 10 }, (_, i) => D.gearTier(R, i)), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
  assert.deepStrictEqual([0, 1, 2].map((i) => D.gearTier('x', i)), [0, 1, 2], '認不得的地圖當 5 層')
  const acc = F.makeItem({ id: 1, kind: 'acc', region: R, layer: 9, cycle: 0, power: 36, rarity: 0, random: () => 0, time: 0 })
  assert.strictEqual(acc.name, D.REGIONS[R].accNames[4], '最後一層掉第 5 個名字的飾品')
  assert.strictEqual(F.enhanceCost({ ...acc, plus: 0 }).common, F.enhanceCost({ ...acc, region: 'land', layer: 4, plus: 0 }).common, '最深那層的強化材料跟 5 層的第 5 層一樣')
  let dseed = 3
  const deepRpg = new Rpg({ random: () => ((dseed = (dseed * 1103515245 + 12345) % 2147483648) / 2147483648), now: () => 0 })
  deepRpg.setActive(hero)
  assert.strictEqual(deepRpg.region(), R)
  // 探險往下探：一輪總共 3000 次，越深越多
  const needs = Array.from({ length: 9 }, (_, i) => {
    deepRpg.state.explore[R] = { cycle: 0, layer: i, digs: 0 }
    deepRpg.mascot().prog.maxLayer = i
    return deepRpg.exploreProgress(R).need
  })
  assert(needs.every((n, i) => i === 0 || n > needs[i - 1]), `越深要挖越多次：${needs}`)
  assert(Math.abs(needs.reduce((a, b) => a + b, 0) - 3000) <= 5, `一輪總共大約 3000 次：${needs.reduce((a, b) => a + b, 0)}`)
  // 挖到哪個收藏品：沒有抽到的稀有度就往下找最接近的，再沒有才往上
  const L9 = D.MAPS[R][9]
  const L8 = D.MAPS[R][8]
  assert.strictEqual(deepRpg.pickTreasure(L9, 3).rarity, 3)
  assert.strictEqual(deepRpg.pickTreasure(L9, 2).rarity, 0, '沒有史詩：往下找到普通')
  assert.strictEqual(deepRpg.pickTreasure(L9, 0).rarity, 0)
  assert.strictEqual(deepRpg.pickTreasure(L8, 0).rarity, 2, '只有史詩：往上找')
  assert.strictEqual(D.TREASURES[L9.treasures[1].id].rarity, 3, '圖鑑裡的稀有度照寫的')
  // 打到第 10 層：敵人照這一層的等級，頭目多 1 級；挖寶用這一層的收藏品
  const pr = deepRpg.mascot().prog
  Object.assign(pr, { maxCycle: 0, maxLayer: 9, cycle: 0, layer: 9, wins: 0 })
  for (let i = 0; i < 20; i++) {
    const e = deepRpg.makeEnemy(false)
    assert(e.level >= 32 && e.level <= 35, `第 10 層的小怪 Lv.32～35（${e.level}）`)
  }
  assert.strictEqual(deepRpg.makeEnemy(true).level, 36)
  for (let t = 0; t < 3 * 3600; t += 5) deepRpg.tick(5, 'active')
  // 存檔裡打到的層比地圖現在的層數還深（作者把層數改少了）：收進最後一層
  const save = JSON.parse(JSON.stringify(deepRpg.toJSON()))
  save.mascots['sample:swordsman'].prog = { maxCycle: 1, maxLayer: 8, cycle: 1, layer: 7, wins: 12 }
  const back = new Rpg({ random: () => 0.5, now: () => 0 })
  back.load(save)
  assert.deepStrictEqual(back.state.mascots['sample:swordsman'].prog, { maxCycle: 1, maxLayer: 4, cycle: 1, layer: 4, wins: 0 }, '層數變少：收進第 5 層')
  back.setActive(hero)
  assert.strictEqual(back.mascot().prog.maxLayer, 9, '層數沒變的照舊')
}
console.log('層數 3～10、收藏品 1～4 個 OK')

// 造型包拿掉之後讀檔：進度、裝備都收著，不會壞
assert(S.removePack('sample', userData))
assert.strictEqual(S.loadPacks(userData).packs.length, 0)

// 編輯器：檔名換成可以當 id、檔名的樣子（中文、空白、大寫都換掉）
const { safeName } = require('../src/main/skin-editor')
assert.strictEqual(safeName('Hero Walk 01.PNG'), 'hero-walk-01')
assert.strictEqual(safeName('中文.png'), 'image', '全部換掉了就用預設的')
assert.strictEqual(safeName('_x_'), 'x')
assert.strictEqual(safeName('../../evil'), 'evil', '不會留下路徑')
// 邊改邊檢查：還沒存的內容（raw）照一樣的規則檢查，每個問題帶著是哪一欄（path）；磁碟上的不受影響
{
  const raw = JSON.parse(fs.readFileSync(path.join(sample, 'pack.json'), 'utf8'))
  raw.characters[0].name = ''
  raw.maps[0].layers[1].treasures = []
  const r = S.validatePack(sample, { raw, paths: true, maxErrors: 300 })
  assert(!r.ok)
  assert(r.problems.some((x) => x.path === 'characters[0].name' && x.msg.includes('一定要填')), '名字空的：哪一欄')
  assert(r.problems.some((x) => x.path === 'maps[0].layers[1].treasures'), '收藏品一個都沒有：哪一欄')
  assert(S.validatePack(sample).ok && !S.validatePack(sample).problems, '磁碟上的照樣沒問題；沒要 paths 就不給')
}
console.log('編輯器 OK')
console.log('全部通過')
