'use strict'

/**
 * 造型包編輯器的表單（docs/skins.md「造型包視窗與編輯器」第 6b 步）：地圖（每層的怪物、頭目、收藏品）和角色。
 *
 * 跟 editor.js 是同一個頁面的一般 script，共用它的 pack、el、markDirty、sheetInfo、showView 等。
 * 改的是 pack.json 原本的樣子；每一欄能填什麼、多長照 skins.js 的檢查（validatePack），
 * 沒填的選填欄位直接拿掉（讀的時候用預設值），不會寫一堆空字串進去。
 * 動畫在「動畫」頁組，這裡只列出每個動作有沒有、按「編輯動畫」跳過去；圖示在小視窗裡點格子選。
 */

const BASE_NAMES = [['land', '大地'], ['sky', '天空'], ['water', '水域']]
const RARITY_NAMES = ['普通', '稀有', '史詩', '傳說']
const RARITY_KEYS = ['common', 'rare', 'epic', 'legendary'] // pack.json 裡收藏品的 rarity（同 skins.js）
/** 裝備特色加的數值（skins.js 的 SIG_STATS，名字同冒險視窗）。 */
const SIG_NAMES = [
  ['atkP', '攻擊 %'], ['defP', '防禦 %'], ['hpP', '體力 %'], ['spdP', '速度 %'], ['crit', '爆擊率'],
  ['critDmg', '爆擊傷害'], ['eva', '閃避'], ['dig', '挖掘速度'], ['luck', '幸運'], ['regen', '體力回復'],
]
const CHAR_ACT_GROUPS = [
  { name: '基本動作（站著、走路一定要有）', acts: ['idle', 'walk', 'run', 'sleep', 'held', 'fall', 'startle', 'dizzy', 'faint', 'type', 'pounce'] },
  { name: '有給圖才會做的', acts: ['climb', 'hang', 'sit', 'fly', 'takeoff', 'land', 'swim', 'leap'] },
  { name: '冒險的戰鬥', acts: ['attack', 'hit'] },
]
const ENEMY_ACT_GROUPS = [{ name: '動作（站著一定要有）', acts: ['idle', 'walk', 'attack', 'hit', 'die'] }]
/** 沒給的時候怎麼辦（docs/skins.md 的表）。 */
const FALLBACK = {
  walk: '用站著的', run: '走路播快一點', sleep: '站著的慢慢播', held: '用掉下來或站著的', fall: '用被抓著或站著的',
  startle: '晃一下', dizzy: '用晃動的效果', faint: '用倒下的效果', type: '用站著的', pounce: '用平常的動作',
  climb: '不會爬牆', hang: '不會倒掛（只有爬牆的話像黑熊）', sit: '爬上視窗後用站著的', fly: '不會飛', takeoff: '直接用飛的',
  land: '直接停下來', swim: '不會游', leap: '不會跳出水面', attack: '程式畫的撲過去', hit: '程式畫的晃動', die: '程式畫的倒下',
}
const MAX_MAPS = 10
const MAX_CHARS = 20
const MAX_ENEMIES = 5
const MIN_LAYERS = 3 // 一張地圖 3～10 層（同 skins.js 的 LIMITS）
const MAX_LAYERS = 10
const MAX_TREASURES = 4 // 每層 1～4 個收藏品
const GEAR_TIERS = 5 // 裝備、飾品的名字和圖示固定 5 個

/**
 * 5 個裝備、飾品名字各用在哪幾層（同 rpg-data.js 的 gearTier：照深度四捨五入）：
 * 5 層就是第 1～5 層；10 層是第 1～2 層、第 3～4 層……；3 層的話第 2、4 個用不到。
 */
function tierLabels(n) {
  const out = Array.from({ length: GEAR_TIERS }, () => [])
  for (let i = 0; i < n; i++) out[n > 1 ? Math.round((i * (GEAR_TIERS - 1)) / (n - 1)) : 0].push(i + 1)
  return out.map((ls) => (!ls.length ? '用不到' : ls.length === 1 ? `第 ${ls[0]} 層` : `第 ${ls[0]}～${ls[ls.length - 1]} 層`))
}

/** 這張地圖幾層（找不到或格式不對當 5 層）。 */
function layersOfMap(mapId) {
  const m = asArray(pack.maps).find((x) => isObj(x) && x.id === mapId)
  return m && Array.isArray(m.layers) && m.layers.length ? m.layers.length : 5
}

/** 收藏品的稀有度（0～3）：有寫 rarity 照寫的，沒寫照順序。 */
function rarityOf(t, order) {
  if (Number.isInteger(t.rarity) && t.rarity >= 0 && t.rarity <= 3) return t.rarity
  const k = RARITY_KEYS.indexOf(t.rarity)
  return k >= 0 ? k : Math.min(3, order)
}

// ---------------------------------------------------------------- 欄位小工具

/**
 * 每個表單物件在 pack.json 的哪裡（例如 maps[0].layers[1].enemies[0]），畫的時候記下來；
 * 欄位的 data-path 就是「物件的路徑.欄位名」，邊改邊檢查（editor.js 的 applyMarks）照這個標出有問題的欄位。
 */
const PATHS = new WeakMap()
function setPath(obj, p) {
  if (obj && typeof obj === 'object') PATHS.set(obj, p)
  return obj
}
function keyPath(obj, key) {
  const base = PATHS.get(obj)
  if (base === undefined) return undefined
  return Array.isArray(obj) ? `${base}[${key}]` : `${base}.${key}`
}

/**
 * 一列：左邊名稱，右邊輸入，底下小字說明。用 div 不用 label：右邊常常是好幾個控制項（勾選、按鈕），
 * 包在 label 裡的話點左邊的字會去按到第一個（例如點「顏色」就把自己選顏色關掉）。
 */
function field(label, control, note) {
  return el('div', { class: 'ed-field' }, el('span', { text: label }), control, note ? el('small', { text: note }) : null)
}

/** 文字欄位：空的選填欄位直接拿掉。onInput 給清單即時更新名字用。 */
function textIn(obj, key, { max, multiline = false, placeholder, required = false, onInput } = {}) {
  const dp = keyPath(obj, key)
  const i = multiline ? el('textarea', { rows: 3, maxlength: max, placeholder, 'data-path': dp }) : el('input', { type: 'text', maxlength: max, placeholder, 'data-path': dp })
  i.value = typeof obj[key] === 'string' ? obj[key] : ''
  i.classList.toggle('bad', required && !i.value.trim())
  i.addEventListener('input', () => {
    if (i.value === '' && !required) delete obj[key]
    else obj[key] = i.value
    i.classList.toggle('bad', required && !i.value.trim())
    markDirty()
    if (onInput) onInput(i.value)
  })
  return i
}

/** 數字欄位：超過範圍就用最接近的；空的拿掉（用預設值，placeholder 寫預設是多少）。 */
function numIn(obj, key, min, max, { step = 1, int = true, placeholder } = {}) {
  const i = el('input', { type: 'number', min, max, step, placeholder, 'data-path': keyPath(obj, key) })
  if (typeof obj[key] === 'number') i.value = obj[key]
  i.addEventListener('change', () => {
    if (i.value === '') delete obj[key]
    else {
      let v = Number(i.value)
      if (!Number.isFinite(v)) v = min
      v = Math.max(min, Math.min(max, int ? Math.round(v) : Math.round(v * 100) / 100))
      obj[key] = v
      i.value = v
    }
    markDirty()
  })
  return i
}

/** 下拉選單：options 是 [值, 名字]；none 有給的話多一個「沒有」（選了就拿掉這一欄）。 */
function selectIn(obj, key, options, { none, onChange } = {}) {
  const s = el('select', { 'data-path': keyPath(obj, key) },
    none ? el('option', { value: '', text: none, selected: obj[key] === undefined }) : null,
    options.map(([v, t]) => el('option', { value: v, text: t, selected: obj[key] === v })))
  s.addEventListener('change', () => {
    if (s.value === '') delete obj[key]
    else obj[key] = s.value
    markDirty()
    if (onChange) onChange(s.value)
  })
  return s
}

/**
 * id 欄位：小寫英文、數字、- 和 _；跟 used() 裡的不能重複。改了叫 onRename(舊, 新)。
 * 存檔裡用 id 記進度，玩過之後改 id 進度會對不上，所以旁邊寫提醒。
 */
function idIn(obj, used, onRename) {
  const i = el('input', { type: 'text', maxlength: 40, spellcheck: 'false', 'data-path': keyPath(obj, 'id') })
  i.value = obj.id || ''
  const err = el('span', { class: 'ed-error' })
  i.addEventListener('change', () => {
    const v = i.value.trim()
    if (v === obj.id) return
    if (!LOCAL_ID.test(v)) {
      err.textContent = '只能用小寫英文、數字、- 和 _（第一個字是英文或數字）'
      i.classList.add('bad')
      return
    }
    if (used().has(v)) {
      err.textContent = `「${v}」已經有了`
      i.classList.add('bad')
      return
    }
    err.textContent = ''
    i.classList.remove('bad')
    const old = obj.id
    obj.id = v
    if (onRename) onRename(old, v)
    markDirty()
  })
  return el('span', { class: 'ed-id' }, i, err)
}

/** 沒用過的 id：base、base-2、base-3…… */
function freeLocalId(base, used) {
  let id = base
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`
  return id
}

const asArray = (v) => (Array.isArray(v) ? v : [])
const mapsOf = () => {
  if (!Array.isArray(pack.maps)) pack.maps = []
  return pack.maps
}
const charsOf = () => {
  if (!Array.isArray(pack.characters)) pack.characters = []
  return pack.characters
}

/** 每張地圖的每一層：(L, mi, li)。 */
function eachLayer(fn) {
  asArray(pack.maps).forEach((m, mi) => { if (isObj(m)) asArray(m.layers).forEach((L, li) => { if (isObj(L)) fn(L, mi, li, m) }) })
}

/** 已經用掉的 id（怪物和頭目共用一套、收藏品一套、地圖一套、角色一套），except 是自己（改 id 時不算）。 */
function usedIds(kind, except) {
  const s = new Set()
  if (kind === 'map') asArray(pack.maps).forEach((m) => isObj(m) && m.id && s.add(m.id))
  if (kind === 'char') asArray(pack.characters).forEach((c) => isObj(c) && c.id && s.add(c.id))
  if (kind === 'foe') eachLayer((L) => { asArray(L.enemies).forEach((e) => isObj(e) && e.id && s.add(e.id)); if (isObj(L.boss) && L.boss.id) s.add(L.boss.id) })
  if (kind === 'treasure') eachLayer((L) => { asArray(L.treasures).concat(L.hard ? [L.hard] : []).forEach((t) => isObj(t) && t.id && s.add(t.id)) })
  if (except) s.delete(except)
  return s
}

/** 預設的動畫：這一類資料夾的第一張圖的第一格（沒有就用任何一張圖）；一張圖都沒有回傳 null。 */
function defaultSpec(folder) {
  const sid = sheetsIn(folder)[0] || Object.keys(pack.sheets)[0]
  return sid ? { sheet: sid, from: 0, count: 1, fps: 8 } : null
}

// ---------------------------------------------------------------- 圖示

let iconPick = null // { done(icon | null), folder }

/** 圖示按鈕：顯示選到的那一格，沒選的話寫「程式畫的」；按下去打開選圖示的小視窗。arr[idx] 也可以（武器的 5 個圖示）。 */
function iconBtn(holder, key, folder = 'items', onChange) {
  const b = el('button', { type: 'button', class: 'ed-icon-btn', title: '選圖示（點一下）', 'data-path': keyPath(holder, key) })
  const paint = () => {
    b.textContent = ''
    const v = holder[key]
    const info = isObj(v) ? sheetInfo(v.sheet) : null
    if (info && info.ready) b.append(thumb(info, Number.isInteger(v.frame) ? v.frame : 0, 32))
    else b.append(el('small', { text: isObj(v) ? (info ? '載入中' : '找不到圖') : '程式畫的' }))
  }
  paint()
  b.addEventListener('click', () => openIconPicker(holder[key], folder, (pick) => {
    if (pick) holder[key] = pick
    else if (Array.isArray(holder)) holder[key] = null
    else delete holder[key]
    markDirty()
    paint()
    if (onChange) onChange()
  }))
  return b
}

function openIconPicker(current, folder, done) {
  iconPick = { done, folder }
  const sel = $('#icon-sheet')
  sel.textContent = ''
  const ids = Object.keys(pack.sheets)
  const start = isObj(current) && pack.sheets[current.sheet] ? current.sheet : sheetsIn(folder)[0] || ids[0] || ''
  sel.append(...sheetOptions(start))
  $('#icon-error').textContent = ids.length ? '' : '還沒有圖片：先按「加一張圖」'
  drawIconGrid(isObj(current) ? current : null)
  $('#dlg-icon').showModal()
}

function drawIconGrid(current) {
  const box = $('#icon-grid')
  box.textContent = ''
  const sid = $('#icon-sheet').value
  const info = sid && sheetInfo(sid)
  if (!info || !info.ready) {
    if (sid) box.append(el('p', { class: 'ed-note', text: '圖片載入中' }))
    return
  }
  const picked = current && current.sheet === sid ? [current.frame || 0] : []
  box.append(sheetCanvas(info, fitZoom('auto', info.w, 700), picked, (f) => {
    $('#dlg-icon').close()
    iconPick.done({ sheet: sid, frame: f })
  }))
}

$('#icon-sheet').addEventListener('change', () => drawIconGrid(null))
$('#icon-cancel').addEventListener('click', () => $('#dlg-icon').close())
$('#icon-clear').addEventListener('click', () => {
  $('#dlg-icon').close()
  iconPick.done(null)
})
$('#icon-add').addEventListener('click', async () => {
  const sid = await addSheetImage(iconPick.folder)
  if (!sid) return
  const sel = $('#icon-sheet')
  sel.textContent = ''
  sel.append(...sheetOptions(sid))
  setTimeout(() => drawIconGrid(null), 300) // 等圖載入
})

// ---------------------------------------------------------------- 動作（動畫）

/**
 * 一張卡片列出這個角色、怪物的動作：有的顯示幾格、幾個版本，按「編輯動畫」跳到「動畫」頁；
 * 沒有的寫用什麼代替，按「加上」先用這一類資料夾的第一張圖的第一格，再跳過去選格子。
 * keyBase 是「動畫」頁的 key（c0、m0.1.e2、m0.1.boss），folder 是加圖放哪一類，back 是從動畫頁回來的地方。
 */
function animsCard(owner, groups, required, keyBase, folder, back) {
  if (!isObj(owner.anims)) owner.anims = {}
  const anims = owner.anims
  const ap = keyPath(owner, 'anims')
  const box = el('div', { class: 'ed-slots' })
  const go = (act) => {
    curSlot = `${keyBase}.${act}`
    curVariant = 0
    animReturn = back
    showView('anims')
  }
  for (const g of groups) {
    box.append(el('div', { class: 'ed-group', text: g.name }))
    for (const act of g.acts) {
      const v = anims[act]
      const n = Array.isArray(v) ? v.length : v ? 1 : 0
      const m = readSpec(Array.isArray(v) ? v[0] : v)
      const info = n && m.sheet ? sheetInfo(m.sheet) : null
      const need = required.includes(act)
      box.append(el('div', { class: `ed-slot${n ? '' : ' empty'}${need && !n ? ' bad' : ''}`, 'data-path': ap && `${ap}.${act}` },
        info && info.ready && m.frames.length ? thumb(info, m.frames[0], 32) : el('canvas', { width: 32, height: 32 }),
        el('span', { class: 'ed-item-text' }, el('span', { text: `${ACT_NAMES[act] || act}（${act}）` }),
          el('small', { text: n ? `${m.frames.length} 格${n > 1 ? `，${n} 個版本` : ''}` : need ? '一定要有' : `沒有：${FALLBACK[act] || '用代替的'}` })),
        n ? el('button', { type: 'button', class: 'btn small', text: '編輯動畫', onclick: () => go(act) }) : null,
        n && !need ? el('button', { type: 'button', class: 'btn small danger', text: '拿掉', onclick: () => {
          delete anims[act]
          markDirty()
          renderView()
        } }) : null,
        !n ? el('button', { type: 'button', class: `btn small${need ? ' primary' : ''}`, text: '加上', onclick: () => {
          const spec = defaultSpec(folder)
          if (!spec) {
            setStatus(`先加一張${folderName(folder)}的圖`, 'dirty')
            return
          }
          anims[act] = spec
          markDirty()
          go(act)
        } }) : null))
    }
  }
  return el('div', { class: 'card' },
    el('div', { class: 'ed-row' }, el('h2', { text: '動作' }),
      el('button', { type: 'button', class: 'btn small', text: `加一張${folderName(folder)}的圖`, onclick: async () => { if (await addSheetImage(folder)) renderView() } }),
      el('button', { type: 'button', class: 'btn small', text: '拼多張圖', onclick: () => startStitch(folder, () => renderView()) })),
    el('p', { class: 'ed-note', text: `動畫在「動畫」頁組：按「加上」會先用 images/${folder} 的第一張圖的第一格，再到動畫頁點格子。` }),
    box)
}

// ---------------------------------------------------------------- 角色

function renderChars() {
  const chars = charsOf()
  if (curChar >= chars.length) curChar = Math.max(0, chars.length - 1)
  const list = $('#char-list')
  list.textContent = ''
  const labels = []
  chars.forEach((c, ci) => {
    if (!isObj(c)) return
    const idle = c.anims && readSpec(Array.isArray(c.anims.idle) ? c.anims.idle[0] : c.anims.idle)
    const info = idle && idle.sheet ? sheetInfo(idle.sheet) : null
    const name = el('span', { text: c.name || '（沒有名字）' })
    labels[ci] = name
    list.append(el('button', { type: 'button', class: ci === curChar ? 'on' : '', 'data-path': `characters[${ci}]`, onclick: () => { curChar = ci; renderChars() } },
      info && info.ready && idle.frames.length ? thumb(info, idle.frames[0], 36) : el('canvas', { width: 36, height: 36 }),
      el('span', { class: 'ed-item-text' }, name, el('small', { text: `${c.id || ''}・${mapName(c.map)}` }))))
  })
  if (!chars.length) list.append(el('p', { class: 'ed-empty', text: '還沒有角色' }))
  $('#char-add').disabled = chars.length >= MAX_CHARS

  const box = $('#char-detail')
  box.textContent = ''
  const c = chars[curChar]
  if (!isObj(c)) {
    box.append(el('p', { class: 'ed-empty', text: '按左邊的「新增角色」' }))
    return
  }
  const ci = curChar
  setPath(c, `characters[${ci}]`)
  const back = { view: 'chars', label: `角色「${c.name || c.id}」` }
  const maps = asArray(pack.maps).filter(isObj)
  // 基本
  const move = el('div', { class: 'ed-row' },
    selectIn(c, 'move', [['walk', '走路（有爬牆的圖可以爬牆）'], ['fly', '飛（要有 fly 的圖）'], ['swim', '游（要有 swim 的圖）']], { none: '照給了哪些圖自動選', onChange: () => renderChars() }))
  const swimming = c.move === 'swim' || (c.move === undefined && c.anims && c.anims.swim && !c.anims.fly)
  if (swimming) {
    const aq = el('input', { type: 'checkbox', checked: c.aquatic === true })
    aq.addEventListener('change', () => {
      if (aq.checked) c.aquatic = true
      else delete c.aquatic
      markDirty()
    })
    move.append(el('label', { class: 'ed-inline' }, aq, '一直待在水裡、不上岸（像魚）'))
  }
  const apBox = apField(c)
  box.append(el('div', { class: 'card' },
    el('h2', { text: '角色' }),
    field('id', idIn(c, () => usedIds('char', c.id)), '存檔裡用 id 記等級、裝備；玩過之後再改的話進度會對不上'),
    field('名字', textIn(c, 'name', { max: 12, required: true, onInput: (v) => { if (labels[ci]) labels[ci].textContent = v || '（沒有名字）' } })),
    field('地圖', selectIn(c, 'map', maps.map((m) => [m.id, `${m.name || m.id}（${m.id}）`]), { none: maps.length ? '（還沒選）' : '（先新增一張地圖）' }), '只有這張地圖的角色進得去，冒險時在這張地圖打怪'),
    field('個性', textIn(c, 'trait', { max: 60, placeholder: '一句話介紹，冒險視窗的角色頁會顯示' })),
    field('大小', numIn(c, 'size', 24, 256, { placeholder: '64' }), '桌面上頭頂離腳底多高（px，大小 100% 時），24～256，沒填是 64'),
    field('Lv.1 的點數', apBox, `跟原本的吉祥物一樣，Lv.1 有 ${AP_START} 點，這裡決定一開始怎麼分；之後升級的點數玩家自己加，重新設定「恢復原本的加法」時照這個比例把全部點數分完。全部 0 的話平均分`),
    field('移動方式', move, '桌面上怎麼動：走路型有爬牆、倒掛的圖會爬，飛行型、游泳型要有 fly、swim 的圖'),
  ))
  box.append(animsCard(c, CHAR_ACT_GROUPS, ['idle', 'walk'], `c${ci}`, 'characters', back))
  box.append(gearCard(c, 'weapon'), gearCard(c, 'armor'))
  box.append(el('div', { class: 'ed-row' }, el('button', { type: 'button', class: 'btn small danger', text: '刪掉這個角色', onclick: () => {
    chars.splice(ci, 1)
    if (!chars.length) delete pack.characters
    markDirty()
    renderChars()
  } }), el('span', { class: 'ed-note', text: '刪掉之後記得儲存；冒險的進度還留在存檔裡' })))
  applyMarks()
}

// ---------------------------------------------------------------- Lv.1 的點數

const AP_START = 8 // Lv.1 一開始有幾點（同 skins.js、rpg/formulas.js）
const AP_ROWS = [['str', '力量 STR'], ['dex', '敏捷 DEX'], ['int', '智力 INT'], ['luk', '幸運 LUK']]

/** 照比例換成剛好 8 點（同 skins.js 的 apToStart，舊的 0～100 比重打開來看就是換好的樣子）。 */
function apToStart(w) {
  const keys = AP_ROWS.map(([k]) => k)
  const sum = keys.reduce((n, k) => n + (w[k] || 0), 0)
  if (!sum) return null
  const exact = keys.map((k) => ((w[k] || 0) / sum) * AP_START)
  const out = exact.map(Math.floor)
  let left = AP_START - out.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) {
    if (left <= 0) break
    out[i]++
    left--
  }
  return Object.fromEntries(keys.map((k, i) => [k, out[i]]))
}

/**
 * Lv.1 的 8 點怎麼分：四格加起來最多 8（打字的當下就擋，不能超過），同一列最後寫還剩幾點。
 * 打字時版面不能動（使用者要的）：還剩幾點固定寬度、跟輸入框同一列，不會換行把下面的欄位擠上擠下。
 * 都是 0 的話整個拿掉（平均分）；舊的造型包寫的是 0～100 的比重，打開來直接顯示換成 8 點的樣子，改了才寫回去。
 */
function apField(c) {
  const cur = isObj(c.ap) ? c.ap : null
  const sum0 = cur ? AP_ROWS.reduce((n, [k]) => n + (Number.isInteger(cur[k]) ? cur[k] : 0), 0) : 0
  const vals = Object.fromEntries(AP_ROWS.map(([k]) => [k, 0]))
  const start = cur && sum0 > 0 && sum0 !== AP_START ? apToStart(cur) : cur
  if (start) for (const [k] of AP_ROWS) vals[k] = Number.isInteger(start[k]) ? start[k] : 0
  // 點數條：8 格各代表 1 點，照分到哪一項上色（同輸入框前面的小圓點），沒分的是空格；旁邊寫還剩幾點
  const pips = Array.from({ length: AP_START }, () => el('span', { class: 'ed-pip' }))
  const left = el('span', { class: 'ed-ap-left' })
  const meter = el('div', { class: 'ed-ap-meter' }, el('span', { class: 'ed-pips' }, pips), left)
  const paint = () => {
    const used = AP_ROWS.reduce((n, [k]) => n + vals[k], 0)
    // 全部 0 是平均分：點數條照 2／2／2／2 畫淡一點
    const shown = used ? vals : Object.fromEntries(AP_ROWS.map(([k]) => [k, AP_START / 4]))
    let i = 0
    for (const [k] of AP_ROWS) for (let n = 0; n < shown[k]; n++) pips[i++].className = `ed-pip ${k}${used ? '' : ' faint'}`
    while (i < AP_START) pips[i++].className = 'ed-pip'
    left.textContent = used ? (used === AP_START ? '剛好 8 點' : `還剩 ${AP_START - used} 點`) : '平均分'
    left.className = `ed-ap-left${used && used !== AP_START ? ' bad' : used ? ' ok' : ''}`
  }
  const commit = () => {
    const used = AP_ROWS.reduce((n, [k]) => n + vals[k], 0)
    if (used) c.ap = { ...vals }
    else delete c.ap
    markDirty()
    paint()
  }
  const row = el('div', { class: 'ed-row', 'data-path': keyPath(c, 'ap') })
  for (const [k, label] of AP_ROWS) {
    const i = el('input', { type: 'number', min: 0, max: AP_START, step: 1 })
    i.value = vals[k]
    // 打字的當下就限制：這一格最多是 8 減掉其他三格
    i.addEventListener('input', () => {
      const others = AP_ROWS.reduce((n, [o]) => n + (o === k ? 0 : vals[o]), 0)
      let v = Math.round(Number(i.value))
      if (!Number.isFinite(v) || v < 0) v = 0
      if (v > AP_START - others) v = AP_START - others
      if (String(v) !== i.value && i.value !== '') i.value = v
      vals[k] = v
      commit()
    })
    i.addEventListener('change', () => { i.value = vals[k] })
    row.append(el('label', { class: 'ed-inline' }, el('span', { class: `ed-dot ${k}` }), label, i))
  }
  paint()
  return el('div', { class: 'ed-ap' }, meter, row)
}

const mapName = (id) => {
  const m = asArray(pack.maps).find((x) => isObj(x) && x.id === id)
  return m ? m.name || m.id : '還沒選地圖'
}

/**
 * 5 個名字的欄位（裝備、飾品，每升一層換下一個）：pack.json 裡 5 個都要有字，
 * 所以改了其中一個，沒填的就補上預設的名字；5 個都跟預設一樣的話整個拿掉。
 * get() / set(names | undefined) 讀寫那個清單，defaults 是預設的 5 個名字（同 skins.js）。
 */
function namesInputs(get, set, defaults, i, path) {
  const n = el('input', { type: 'text', maxlength: 16, placeholder: defaults[i], 'data-path': path && `${path}[${i}]` })
  const cur = get()
  n.value = Array.isArray(cur) && typeof cur[i] === 'string' && cur[i] !== defaults[i] ? cur[i] : ''
  n.addEventListener('input', () => {
    const now = Array.isArray(get()) ? get().slice(0, 5) : defaults.slice()
    while (now.length < 5) now.push('')
    now[i] = n.value
    const filled = now.map((x, j) => (typeof x === 'string' && x.trim() ? x : defaults[j]))
    set(filled.every((x, j) => x === defaults[j]) ? undefined : filled)
    markDirty()
  })
  return n
}

/** 專屬武器、護身：5 個名字（每多一層換下一個）、5 個圖示、加的數值。 */
function gearCard(c, kind) {
  const weapon = kind === 'weapon'
  const g = isObj(c[kind]) ? c[kind] : {}
  // 改了什麼都放回角色上；全部都是預設的話整個拿掉，pack.json 才乾淨
  const commit = () => {
    if (Array.isArray(g.icons) && g.icons.every((x) => !x)) delete g.icons
    if (Object.keys(g).length) c[kind] = g
    else delete c[kind]
  }
  const defaults = Array.from({ length: 5 }, (_, j) => `${c.name || '角色'}的${weapon ? '武器' : '護身'} ${j + 1}`)
  const icons = Array.isArray(g.icons) ? g.icons : Array(5).fill(null)
  const gp = `${PATHS.get(c)}.${kind}`
  setPath(g, gp)
  setPath(icons, `${gp}.icons`)
  const rows = el('div', { class: 'ed-gear' })
  const tiers = tierLabels(layersOfMap(c.map))
  for (let i = 0; i < 5; i++) {
    rows.append(el('span', { class: 'ed-note', text: tiers[i] }),
      namesInputs(() => g.names, (v) => {
        if (v) g.names = v
        else delete g.names
        commit()
      }, defaults, i, `${gp}.names`),
      iconBtn(icons, i, 'items', () => {
        g.icons = icons
        commit()
      }))
  }
  const extra = weapon
    ? field('特色', selectIn(g, 'sig', SIG_NAMES, { none: '攻擊 %（預設）', onChange: commit }), '武器除了攻擊以外多加的數值')
    : el('div', {},
      field('主要數值', selectIn(g, 'main', [['hp', '體力'], ['def', '防禦']], { none: '體力（預設）', onChange: commit })),
      field('特色', selectIn(g, 'sig', SIG_NAMES, { none: '沒有', onChange: commit }), '護身多加的數值'))
  return el('div', { class: 'card' }, el('h2', { text: weapon ? '專屬武器' : '專屬護身' }),
    el('p', { class: 'ed-note', text: '固定 5 個名字和圖示，越深的層用越後面的（左邊寫著用在這個角色地圖的哪幾層）；沒填的名字用預設的（灰色的字），圖示沒選的用程式畫的。' }), rows, extra)
}

$('#char-add').addEventListener('click', () => {
  const chars = charsOf()
  if (chars.length >= MAX_CHARS) return
  const c = { id: freeLocalId('hero', usedIds('char')), name: '新角色' }
  const m = asArray(pack.maps).find(isObj)
  if (m) c.map = m.id
  const idle = defaultSpec('characters')
  if (idle) c.anims = { idle, walk: { ...idle } }
  chars.push(c)
  curChar = chars.length - 1
  markDirty()
  renderChars()
})

// ---------------------------------------------------------------- 地圖

/** 一隻新的怪物（或頭目）：名字、站著的動畫先用怪物資料夾的第一張圖。 */
function newFoe(id, name) {
  const f = { id, name }
  const idle = defaultSpec('monsters')
  if (idle) f.anims = { idle }
  return f
}

function newMap() {
  const mid = freeLocalId('map', usedIds('map'))
  const foes = usedIds('foe')
  const trs = usedIds('treasure')
  const take = (set, base) => {
    const id = freeLocalId(base, set)
    set.add(id)
    return id
  }
  return {
    id: mid,
    name: '新地圖',
    base: 'land',
    materials: { common: { name: '材料' }, rare: { name: '稀有材料' } },
    layers: Array.from({ length: 5 }, (_, i) => newLayer(mid, i, foes, trs)),
  }
}

/** 新的一層：一種怪物、一隻頭目、普通到傳說 4 個收藏品（id 不跟已經有的撞）。 */
function newLayer(mid, i, foes = usedIds('foe'), trs = usedIds('treasure')) {
  const take = (set, base) => {
    const id = freeLocalId(base, set)
    set.add(id)
    return id
  }
  return {
    name: `第 ${i + 1} 層`,
    enemies: [newFoe(take(foes, `${mid}-${i + 1}-mob`), '怪物')],
    boss: newFoe(take(foes, `${mid}-${i + 1}-boss`), '頭目'),
    treasures: RARITY_NAMES.map((r, ti) => ({ id: take(trs, `${mid}-${i + 1}-t${ti + 1}`), name: `${r}收藏品` })),
  }
}

$('#map-add').addEventListener('click', () => {
  const maps = mapsOf()
  if (maps.length >= MAX_MAPS) return
  maps.push(newMap())
  curMap = maps.length - 1
  curLayer = 0
  markDirty()
  renderMaps()
})

function renderMaps() {
  const maps = mapsOf()
  if (curMap >= maps.length) curMap = Math.max(0, maps.length - 1)
  const list = $('#map-list')
  list.textContent = ''
  const labels = []
  maps.forEach((m, mi) => {
    if (!isObj(m)) return
    const name = el('span', { text: m.name || '（沒有名字）' })
    labels[mi] = name
    const base = (BASE_NAMES.find(([b]) => b === m.base) || [, '？'])[1]
    list.append(el('button', { type: 'button', class: mi === curMap ? 'on' : '', 'data-path': `maps[${mi}]`, onclick: () => { curMap = mi; renderMaps() } },
      el('span', { class: 'ed-swatch', style: undefined }),
      el('span', { class: 'ed-item-text' }, name, el('small', { text: `${m.id || ''}・${base}` }))))
    const sw = list.lastChild.querySelector('.ed-swatch')
    const cs = Array.isArray(m.colors) && m.colors.length === 3 ? m.colors : null
    if (cs) sw.style.background = `linear-gradient(${cs[0]}, ${cs[1]} 55%, ${cs[2]} 56%)`
  })
  if (!maps.length) list.append(el('p', { class: 'ed-empty', text: '還沒有地圖（至少要一張）' }))
  $('#map-add').disabled = maps.length >= MAX_MAPS

  const box = $('#map-detail')
  box.textContent = ''
  const m = maps[curMap]
  if (!isObj(m)) {
    box.append(el('p', { class: 'ed-empty', text: '按左邊的「新增地圖」：會建好 5 層（可以改成 3～10 層），每層一種怪物、一隻頭目、4 個收藏品，再改名字、換圖' }))
    return
  }
  const mi = curMap
  setPath(m, `maps[${mi}]`)
  const back = { view: 'maps', label: `地圖「${m.name || m.id}」` }

  // 顏色：三個（上面、中間、地面），沒勾就照借的天空／大地／水域
  const colorBox = el('div', { class: 'ed-row', 'data-path': `maps[${mi}].colors` })
  const useColors = el('input', { type: 'checkbox', checked: Array.isArray(m.colors) })
  const drawColors = () => {
    colorBox.textContent = ''
    colorBox.append(el('label', { class: 'ed-inline' }, useColors, '自己選顏色'))
    if (!Array.isArray(m.colors)) return
    ;['上面（天空）', '中間（遠方）', '地面'].forEach((label, i) => {
      const ci = el('input', { type: 'color', value: m.colors[i] || '#cccccc' })
      ci.addEventListener('input', () => {
        m.colors[i] = ci.value
        markDirty()
      })
      colorBox.append(el('label', { class: 'ed-inline' }, label, ci))
    })
  }
  useColors.addEventListener('change', () => {
    if (useColors.checked) m.colors = ['#cfe8b0', '#f4fbe9', '#8cbf5e']
    else delete m.colors
    markDirty()
    drawColors()
  })
  drawColors()
  const infoCard = el('div', { class: 'card' },
    el('h2', { text: '地圖' }),
    field('id', idIn(m, () => usedIds('map', m.id), (old, v) => {
      // 角色的地圖跟著改
      for (const c of asArray(pack.characters)) if (isObj(c) && c.map === old) c.map = v
    }), '存檔裡用 id 記探險進度；玩過之後再改的話進度會對不上'),
    field('名字', textIn(m, 'name', { max: 12, required: true, onInput: (v) => { if (labels[mi]) labels[mi].textContent = v || '（沒有名字）' } })),
    field('類型', selectIn(m, 'base', BASE_NAMES), '跟原本的天空、大地、水域哪一張一樣：決定天賦、飾品的詞條和地區共鳴，沒選顏色的話也用它的顏色'),
    field('介紹', textIn(m, 'intro', { max: 200, multiline: true, placeholder: '地圖頁上的一段介紹' })),
    field('顏色', colorBox, '戰鬥畫面的背景'),
  )

  // 材料、飾品
  if (!isObj(m.materials)) m.materials = {}
  setPath(m.materials, `maps[${mi}].materials`)
  const mat = (k, label) => {
    if (!isObj(m.materials[k])) m.materials[k] = {}
    return field(label, el('div', { class: 'ed-row' }, textIn(m.materials[k], 'name', { max: 12, required: true }), iconBtn(m.materials[k], 'icon')))
  }
  const accRows = el('div', { class: 'ed-gear' })
  const accDefaults = Array.from({ length: 5 }, (_, j) => `${m.name || ''}飾品 ${j + 1}`)
  const accIcons = setPath(Array.isArray(m.accIcons) ? m.accIcons : Array(5).fill(null), `maps[${mi}].accIcons`)
  const accTiers = tierLabels(Array.isArray(m.layers) && m.layers.length ? m.layers.length : 5)
  for (let i = 0; i < 5; i++) {
    accRows.append(el('span', { class: 'ed-note', text: accTiers[i] }),
      namesInputs(() => m.accNames, (v) => {
        if (v) m.accNames = v
        else delete m.accNames
      }, accDefaults, i, `maps[${mi}].accNames`),
      iconBtn(accIcons, i, 'items', () => {
        m.accIcons = accIcons
        if (accIcons.every((x) => !x)) delete m.accIcons
      }))
  }
  const lootCard = el('div', { class: 'card' },
    el('h2', { text: '材料和飾品' }),
    mat('common', '材料'), mat('rare', '稀有材料'),
    field('飾品系列', textIn(m, 'series', { max: 12, placeholder: `${m.name || ''}飾品` }), '這張地圖的飾品系列叫什麼（背包裡的飾品寫「通用・系列名」）；底下是 5 個飾品的名字和圖示，越深的層掉越後面的'),
    accRows)

  // 每一層：3～10 層，可以加、拿掉、往前往後移
  if (!Array.isArray(m.layers)) m.layers = []
  const nL = m.layers.length
  if (curLayer >= nL) curLayer = Math.max(0, nL - 1)
  const tabs = el('div', { class: 'ed-tabs', 'data-path': `maps[${mi}].layers` })
  m.layers.forEach((L, li) => tabs.append(el('button', { type: 'button', class: li === curLayer ? 'on' : '', 'data-path': `maps[${mi}].layers[${li}]`, text: `第 ${li + 1} 層${isObj(L) && L.name ? `・${L.name}` : ''}`, onclick: () => { curLayer = li; renderMaps() } })))
  const layerOp = (fn) => () => {
    fn()
    markDirty()
    renderMaps()
  }
  const swap = (d) => layerOp(() => {
    const j = curLayer + d
    ;[m.layers[curLayer], m.layers[j]] = [m.layers[j], m.layers[curLayer]]
    curLayer = j
  })
  const layerTools = el('div', { class: 'ed-row' },
    el('button', { type: 'button', class: 'btn small', text: '加一層', disabled: nL >= MAX_LAYERS, onclick: layerOp(() => {
      m.layers.push(newLayer(m.id || 'map', nL))
      curLayer = nL
    }) }),
    el('button', { type: 'button', class: 'btn small', text: '往前移', disabled: curLayer <= 0 || !nL, onclick: swap(-1) }),
    el('button', { type: 'button', class: 'btn small', text: '往後移', disabled: curLayer >= nL - 1, onclick: swap(1) }),
    el('button', { type: 'button', class: 'btn small danger', text: '拿掉這一層', disabled: nL <= MIN_LAYERS, onclick: layerOp(() => m.layers.splice(curLayer, 1)) }),
    el('span', { class: 'ed-note', text: `${MIN_LAYERS}～${MAX_LAYERS} 層；一輪的 Lv.1～35 照層數平均分，越後面的層越強` }))
  const layersCard = () => el('div', { class: 'card' }, tabs, layerTools,
    nL ? layerForm(m, mi, curLayer, back) : el('p', { class: 'ed-empty', text: '還沒有任何一層，按「加一層」' }))

  // 刪掉：有角色在用的不能刪
  const users = asArray(pack.characters).filter((c) => isObj(c) && c.map === m.id)
  const deleteRow = el('div', { class: 'ed-row' }, el('button', { type: 'button', class: 'btn small danger', text: '刪掉這張地圖', disabled: users.length > 0, onclick: () => {
    maps.splice(mi, 1)
    markDirty()
    renderMaps()
  } }), el('span', { class: 'ed-note', text: users.length ? `${users.map((c) => c.name || c.id).join('、')} 屬於這張地圖，先換到別的地圖才能刪` : '刪掉之後記得儲存；冒險的進度還留在存檔裡' }))

  // 上面的分頁：一次只看一部分（有問題的分頁標小紅點）
  const P = `maps[${mi}]`
  const MAP_TABS = [
    ['info', '基本資料', [`${P}.id`, `${P}.name`, `${P}.base`, `${P}.intro`, `${P}.colors`]],
    ['loot', '材料和飾品', [`${P}.materials`, `${P}.series`, `${P}.accNames`, `${P}.accIcons`]],
    ['layers', `每一層（${nL}）`, [`${P}.layers`]],
    ['bg', '背景', [`${P}.background`, ...m.layers.map((_, li) => `${P}.layers[${li}].background`)]],
  ]
  if (!MAP_TABS.some(([k]) => k === mapTab)) mapTab = 'info'
  box.prepend(el('div', { class: 'ed-pagetabs', role: 'tablist' }, ...MAP_TABS.map(([k, label, paths]) =>
    el('button', { type: 'button', role: 'tab', class: k === mapTab ? 'on' : '', 'data-path': paths.join('|'), text: label, onclick: () => { mapTab = k; renderMaps() } }))))
  if (mapTab === 'info') box.append(infoCard, deleteRow)
  else if (mapTab === 'loot') box.append(lootCard)
  else if (mapTab === 'bg') box.append(bgCard(m, mi))
  else box.append(layersCard())
  applyMarks()
}

// ---------------------------------------------------------------- 背景（docs/skins.md「地圖層數、收藏品、背景圖」4b）

const STAGE_W = 720 // 冒險視窗的戰鬥畫面多大（adventure.js 的 W、H、GROUND）
const STAGE_H = 210
const STAGE_GROUND = 176
const STAGE_RATIO = STAGE_W / STAGE_H
const CROP_MIN_W = 72 // 框最小多寬（圖上的 px）；720:210 是 24:7，72 × 21 剛好是這個比例
/** 沒有背景圖的地圖照借的天空／大地／水域的顏色畫（同 adventure.js 的 BG）。 */
const BASE_COLORS = { sky: ['#bfe6ff', '#eaf6ff', '#a8d890'], land: ['#f6e2b8', '#fff3dc', '#b89a6a'], water: ['#8fd0ec', '#d8f2fb', '#5aa0c8'] }

/** 剛選了圖、還不知道圖多大的（地圖或那一層）：圖載入好就先框最大的一塊。 */
const needCrop = new WeakSet()

/** pack.json 裡的 background（路徑，或 { file, crop }）→ { file, crop }；沒寫是 null。 */
function bgOf(holder) {
  const v = isObj(holder) ? holder.background : undefined
  if (typeof v === 'string' && v) return { file: v, crop: null }
  if (isObj(v) && typeof v.file === 'string' && v.file) return { file: v.file, crop: Array.isArray(v.crop) ? v.crop : null }
  return null
}

/** 寫回去：沒有圖就拿掉，沒框就只寫路徑，有框寫 { file, crop }。 */
function setBg(holder, file, crop) {
  if (!file) delete holder.background
  else if (crop) holder.background = { file, crop }
  else holder.background = file
}

/** 整張圖照戰鬥畫面的比例最大能框多大（左右置中、靠下，跟沒框的時候畫出來的一樣）。 */
function defaultCrop(W, H) {
  if (W / H > STAGE_RATIO) {
    const w = Math.max(1, Math.min(W, Math.round(H * STAGE_RATIO)))
    return [Math.round((W - w) / 2), 0, w, H]
  }
  const h = Math.max(1, Math.min(H, Math.round(W / STAGE_RATIO)))
  return [0, H - h, W, h]
}

/** 圖上要畫到戰鬥畫面的那一塊（同 adventure.js 的 bgSource）：照比例填滿，多的切左右、上下只切上面。 */
function bgSourceRect(W, H, crop) {
  let [sx, sy, sw, sh] = crop || [0, 0, W, H]
  if (sw / sh > STAGE_RATIO) {
    const nw = sh * STAGE_RATIO
    sx += (sw - nw) / 2
    sw = nw
  } else {
    const nh = sw / STAGE_RATIO
    sy += sh - nh
    sh = nh
  }
  return [sx, sy, sw, sh]
}

/** 這張造型包裡可以選的背景圖：images/backgrounds 裡的，加上 pack.json 已經用到的（可能放在別的地方）。 */
function backgroundChoices() {
  if (bgFiles === null) {
    bgFiles = []
    api.listBackgrounds().then((list) => {
      bgFiles = Array.isArray(list) ? list : []
      if (view === 'maps' && mapTab === 'bg') renderMaps()
    }, () => {})
  }
  const out = new Set(bgFiles)
  for (const m of mapsOf()) {
    if (!isObj(m)) continue
    const own = bgOf(m)
    if (own) out.add(own.file)
    for (const L of asArray(m.layers)) {
      const b = bgOf(L)
      if (b) out.add(b.file)
    }
  }
  return [...out].sort()
}

/**
 * 在 c 上畫 w × h 的戰鬥畫面背景：bg 有圖就畫圖（還在載入、讀不到的寫一行字），沒有就照地圖的顏色畫漸層。
 * 回傳有沒有畫圖（站的台子要不要改成影子）。
 */
function paintStageBg(c, w, h, m, bg) {
  const s = bg ? image(bg.file) : null
  if (s && s.ready) {
    c.imageSmoothingEnabled = true
    c.imageSmoothingQuality = 'high'
    c.drawImage(s.img, ...bgSourceRect(s.w, s.h, bg.crop), 0, 0, w, h)
    return true
  }
  if (s) {
    c.fillStyle = '#3a3546'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#d8d2e6'
    c.font = `${Math.max(10, Math.round(h / 9))}px "Segoe UI", "Microsoft JhengHei", sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(s.error ? `讀不到：${s.error}` : '載入中', w / 2, h / 2)
    return false
  }
  const [top, mid, ground] = Array.isArray(m.colors) && m.colors.length === 3 ? m.colors : BASE_COLORS[m.base] || BASE_COLORS.land
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, top)
  g.addColorStop(1, mid)
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  c.fillStyle = ground
  c.fillRect(0, h * ((STAGE_GROUND - 6) / STAGE_H), w, h)
  return false
}

/** 動作的第一格（有好幾個版本的用第一個版本）：{ info, frame }，圖還沒載入或沒有回傳 null。 */
function firstFrame(anims) {
  const a = isObj(anims) ? anims.idle : null
  const spec = readSpec(Array.isArray(a) ? a[0] : a)
  const info = spec.sheet ? sheetInfo(spec.sheet) : null
  return info && info.ready && spec.frames.length ? { info, frame: spec.frames[0] } : null
}

/**
 * 戰鬥畫面的預覽（720 × 210，跟冒險視窗一樣大小和位置）：背景、站的台子、這張地圖第一個角色在左邊、
 * 這一層第一種怪物在右邊（大小照冒險視窗的算法），虛線是腳踩的地方。
 */
function drawStagePreview(cv, m, li, bg) {
  const k = Math.max(1, window.devicePixelRatio || 1)
  cv.width = STAGE_W * k
  cv.height = STAGE_H * k
  const c = cv.getContext('2d')
  c.setTransform(k, 0, 0, k, 0, 0)
  const onImage = paintStageBg(c, STAGE_W, STAGE_H, m, bg)
  const colors = Array.isArray(m.colors) && m.colors.length === 3 ? m.colors : BASE_COLORS[m.base] || BASE_COLORS.land
  c.fillStyle = onImage ? 'rgba(20,16,30,0.22)' : colors[2]
  for (const x of [160, 560]) {
    c.beginPath()
    if (onImage) c.ellipse(x, STAGE_GROUND, 80, 13, 0, 0, Math.PI * 2)
    else c.ellipse(x, STAGE_GROUND, 110, 20, 0, 0, Math.PI * 2)
    c.fill()
  }
  c.save()
  c.strokeStyle = 'rgba(255,255,255,0.85)'
  c.lineWidth = 1.5
  c.setLineDash([6, 5])
  c.beginPath()
  c.moveTo(0, STAGE_GROUND + 0.5)
  c.lineTo(STAGE_W, STAGE_GROUND + 0.5)
  c.stroke()
  c.restore()
  const ch = asArray(pack.characters).find((x) => isObj(x) && x.map === m.id)
  const cf = ch && firstFrame(ch.anims)
  if (cf) {
    const h = clampInt(ch.size, 24, 256, 64) * 1.2
    drawFrameAt(c, cf.info, cf.frame, 160, ch.move === 'swim' ? STAGE_GROUND - 34 : STAGE_GROUND - 4, h / cf.info.frameH, 1)
  }
  const L = asArray(m.layers)[Math.max(0, li)]
  const foe = isObj(L) ? asArray(L.enemies).find(isObj) : null
  const ff = foe && firstFrame(foe.anims)
  if (ff) {
    const scale = typeof foe.scale === 'number' && foe.scale >= 0.3 && foe.scale <= 3 ? foe.scale : 1
    const h = Math.min(170, (120 * scale) / Math.max(1, ff.info.frameW / ff.info.frameH))
    drawFrameAt(c, ff.info, ff.frame, 560, STAGE_GROUND - 4, h / ff.info.frameH, -1)
  }
}

/**
 * 框選工具：整張圖縮到放得下，框外面調暗；框固定是戰鬥畫面的比例（720:210），
 * 拖曳框裡面移動、拉四個角改大小（對角固定不動），框和虛線（腳踩的地方）跟著畫。
 * 拖曳時直接改 crop、叫 onMove 重畫預覽；放開才算修改（叫 onCommit 寫進 pack.json，再 markDirty）。
 */
function cropTool(crop, s, onMove, onCommit) {
  const W = s.w
  const H = s.h
  const scale = Math.min(640 / W, 360 / H)
  const cw = Math.max(1, Math.round(W * scale))
  const chh = Math.max(1, Math.round(H * scale))
  const dpr = Math.max(1, window.devicePixelRatio || 1)
  const cv = el('canvas', { class: 'ed-crop', width: Math.round(cw * dpr), height: Math.round(chh * dpr) })
  cv.style.width = `${cw}px` // 高度照比例（視窗窄的時候 max-width 縮小也不會變形）
  const ctx = cv.getContext('2d')
  const draw = () => {
    const k = dpr * scale
    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.clearRect(0, 0, W, H)
    ctx.drawImage(s.img, 0, 0, W, H)
    const [x, y, w, h] = crop
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(0, 0, W, y)
    ctx.fillRect(0, y + h, W, H - y - h)
    ctx.fillRect(0, y, x, h)
    ctx.fillRect(x + w, y, W - x - w, h)
    const px = 1 / scale // 畫面上 1 px 在圖上多長
    ctx.lineWidth = 2 * px
    ctx.strokeStyle = '#ffffff'
    ctx.strokeRect(x, y, w, h)
    ctx.save()
    ctx.setLineDash([6 * px, 5 * px])
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 1.5 * px
    const gy = y + (h * STAGE_GROUND) / STAGE_H
    ctx.beginPath()
    ctx.moveTo(x, gy)
    ctx.lineTo(x + w, gy)
    ctx.stroke()
    ctx.restore()
    const hs = 10 * px
    for (const [cx, cy] of corners()) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs)
      ctx.strokeStyle = '#2b2233'
      ctx.lineWidth = 1 * px
      ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs)
    }
  }
  // 左上、右上、左下、右下
  const corners = () => {
    const [x, y, w, h] = crop
    return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]
  }
  const toImg = (ev) => {
    const r = cv.getBoundingClientRect()
    return [((ev.clientX - r.left) / r.width) * W, ((ev.clientY - r.top) / r.height) * H, r.width / W]
  }
  const hit = (ev) => {
    const [px, py, k] = toImg(ev)
    const tol = 10 / k
    const ci = corners().findIndex(([cx, cy]) => Math.abs(px - cx) <= tol && Math.abs(py - cy) <= tol)
    if (ci >= 0) return { mode: 'resize', corner: ci }
    const [x, y, w, h] = crop
    if (px >= x && px <= x + w && py >= y && py <= y + h) return { mode: 'move' }
    return null
  }
  const CURSORS = ['nwse-resize', 'nesw-resize', 'nesw-resize', 'nwse-resize']
  let drag = null
  cv.addEventListener('pointerdown', (ev) => {
    const h = hit(ev)
    if (!h || ev.button !== 0) return
    const [px, py] = toImg(ev)
    // 拉角落的時候固定對角
    const anchor = h.mode === 'resize' ? corners()[3 - h.corner] : null
    drag = { ...h, px, py, orig: crop.slice(), anchor }
    try { cv.setPointerCapture(ev.pointerId) } catch (_) { /* 抓不到也照樣拖（拖到外面放開會停在那裡） */ }
    ev.preventDefault()
  })
  cv.addEventListener('pointermove', (ev) => {
    if (!drag) {
      const h = hit(ev)
      cv.style.cursor = !h ? 'default' : h.mode === 'move' ? 'move' : CURSORS[h.corner]
      return
    }
    const [px, py] = toImg(ev)
    if (drag.mode === 'move') {
      const [ox, oy, w, h] = drag.orig
      crop[0] = Math.max(0, Math.min(W - w, Math.round(ox + px - drag.px)))
      crop[1] = Math.max(0, Math.min(H - h, Math.round(oy + py - drag.py)))
    } else {
      // 往哪個方向長（照拉的是哪個角，不會翻到對角的另一邊）
      const sx = drag.corner % 2 === 1 ? 1 : -1
      const sy = drag.corner >= 2 ? 1 : -1
      const [ax, ay] = drag.anchor
      const availW = sx > 0 ? W - ax : ax
      const availH = sy > 0 ? H - ay : ay
      const maxW = Math.min(availW, availH * STAGE_RATIO)
      let w = Math.max(sx * (px - ax), sy * (py - ay) * STAGE_RATIO)
      w = Math.max(Math.min(CROP_MIN_W, maxW), Math.min(maxW, w))
      let nw = Math.max(1, Math.floor(w))
      let nh = Math.max(1, Math.round(nw / STAGE_RATIO))
      if (nh > availH) {
        nh = Math.max(1, Math.floor(availH))
        nw = Math.max(1, Math.min(Math.floor(availW), Math.round(nh * STAGE_RATIO)))
      }
      crop[0] = sx > 0 ? ax : ax - nw
      crop[1] = sy > 0 ? ay : ay - nh
      crop[2] = nw
      crop[3] = nh
    }
    draw()
    onMove()
  })
  const end = () => {
    if (!drag) return
    const changed = drag.orig.some((v, i) => v !== crop[i])
    drag = null
    if (!changed) return
    if (onCommit) onCommit()
    markDirty()
  }
  cv.addEventListener('pointerup', end)
  cv.addEventListener('pointercancel', end)
  if (s.ready) draw()
  return cv
}

/** 地圖頁的「背景」分頁：上面選地圖預設或哪一層，下面選圖、框選、預覽戰鬥畫面。 */
function bgCard(m, mi) {
  const P = `maps[${mi}]`
  const layers = asArray(m.layers)
  if (curBg >= layers.length || (curBg >= 0 && !isObj(layers[curBg]))) curBg = -1
  const choices = backgroundChoices()
  const mapBg = bgOf(m)

  // 上面一排：地圖預設、每一層，各有一張小縮圖（用地圖預設的那幾層縮圖淡一點）
  const pick = el('div', { class: 'ed-bg-pick' })
  const targets = [{ li: -1, label: '地圖預設', path: `${P}.background` },
    ...layers.map((L, li) => ({ li, label: `第 ${li + 1} 層${isObj(L) && L.name ? `・${L.name}` : ''}`, path: `${P}.layers[${li}].background` }))]
  for (const t of targets) {
    const own = t.li < 0 ? mapBg : bgOf(layers[t.li])
    const cv = el('canvas', { width: 192, height: 56 })
    paintStageBg(cv.getContext('2d'), 192, 56, m, own || (t.li >= 0 ? mapBg : null))
    pick.append(el('button', { type: 'button', class: `${t.li === curBg ? 'on' : ''}${t.li >= 0 && !own ? ' inherit' : ''}`, 'data-path': t.path, title: t.li >= 0 && !own ? '跟地圖預設一樣' : '', onclick: () => {
      curBg = t.li
      renderMaps()
    } }, cv, el('span', { text: t.label })))
  }

  const holder = curBg < 0 ? m : layers[curBg]
  const hp = curBg < 0 ? `${P}.background` : `${P}.layers[${curBg}].background`
  const cur = bgOf(holder)
  let shown = cur || (curBg >= 0 ? mapBg : null)

  // 選圖：已經在造型包裡的，或從電腦選一張（複製到 images/backgrounds）
  const sel = el('select', { 'data-path': hp },
    el('option', { value: '', text: curBg < 0 ? '沒有（照地圖的顏色畫）' : '跟地圖預設一樣' }),
    ...choices.map((f) => el('option', { value: f, text: f.replace(/^images\/backgrounds\//, '') })))
  sel.value = cur ? cur.file : ''
  sel.addEventListener('change', () => {
    setBg(holder, sel.value, null)
    if (sel.value) needCrop.add(holder) // 圖載入好、知道多大就先框最大的一塊
    markDirty()
    renderMaps()
  })
  const err = el('span', { class: 'ed-error' })
  const upload = el('button', { type: 'button', class: 'btn small', text: '從電腦選一張', onclick: async () => {
    const r = await api.addBackground()
    if (!r || !r.ok) {
      showError(r, err)
      return
    }
    if (bgFiles && !bgFiles.includes(r.file)) bgFiles.push(r.file)
    image(r.file, r)
    setBg(holder, r.file, defaultCrop(r.w, r.h))
    markDirty()
    setStatus(`加了背景圖（${r.file}）`)
    renderMaps()
  } })
  const out = el('div', { class: 'card' }, el('h2', { text: '背景' }), pick,
    field('圖片', el('div', { class: 'ed-row' }, sel, upload, err), curBg < 0
      ? '戰鬥畫面的背景，也是冒險視窗裡選層按鈕、探險頁的縮圖；PNG 或 JPG，從電腦選的會複製到 images/backgrounds'
      : '這一層換別張；沒選的話用地圖預設的'))

  // 預覽：跟冒險視窗的戰鬥畫面一樣
  const preview = el('canvas', { class: 'ed-stage-preview' })
  const redraw = () => drawStagePreview(preview, m, curBg, shown)

  // 框選：這一個（地圖預設或這一層）自己有圖、圖載入好了就一定要框（框裡面就是戰鬥畫面看到的）
  const s = cur ? image(cur.file) : null
  if (cur && s && s.ready) {
    // 剛選、剛上傳的圖：先框最大的一塊寫進去
    if (!cur.crop && needCrop.has(holder)) {
      setBg(holder, cur.file, defaultCrop(s.w, s.h))
      cur.crop = holder.background.crop
    }
    needCrop.delete(holder)
    // 舊的、手寫只有路徑的：框先放在整張圖照比例填滿的位置（跟現在畫出來的一樣），拖了才寫進去
    const crop = cur.crop || defaultCrop(s.w, s.h)
    shown = { file: cur.file, crop }
    out.append(field('範圍', el('div', { class: 'ed-crop-box', 'data-path': `${hp}.crop` }, cropTool(crop, s, redraw, () => {
      if (!isObj(holder.background) || holder.background.crop !== crop) setBg(holder, cur.file, crop)
      // 放開之後整個分頁重畫：上面那排的縮圖（這一個，和跟著地圖預設的那幾層）也換成新的範圍
      setTimeout(renderMaps)
    })),`在圖上拖曳框移動、拉四個角改大小：框裡面就是戰鬥畫面看到的樣子，比例固定 720:210，虛線是腳踩的地方（這張圖 ${s.w}×${s.h}）`))
  }
  out.append(field('戰鬥畫面', preview, '跟冒險視窗一樣大小：左邊是這張地圖的第一個角色，右邊是這一層的第一種怪物，虛線是腳踩的地方'))
  redraw()
  return out
}

/** 一層：名字、怪物（1～5 種）、頭目、1～4 個收藏品、困難以上才有的收藏品。 */
function layerForm(m, mi, li, back) {
  const L = isObj(m.layers[li]) ? m.layers[li] : (m.layers[li] = { name: `第 ${li + 1} 層` })
  const lp = `maps[${mi}].layers[${li}]`
  setPath(L, lp)
  if (!Array.isArray(L.enemies)) L.enemies = []
  if (!Array.isArray(L.treasures)) L.treasures = []
  const out = el('div', { class: 'ed-layer' })
  out.append(field('這層的名字', textIn(L, 'name', { max: 16, required: true })))
  if (!isObj(L.boss)) L.boss = newFoe(freeLocalId(`${m.id}-${li + 1}-boss`, usedIds('foe')), '頭目')
  setPath(L.boss, `${lp}.boss`)
  L.enemies.forEach((e, ei) => { if (isObj(e)) setPath(e, `${lp}.enemies[${ei}]`) })
  // 這一層裡的分頁：怪物、頭目、收藏品
  const SUBS = [
    ['foes', `怪物（${L.enemies.length}）`, [`${lp}.enemies`]],
    ['boss', `頭目：${L.boss.name || L.boss.id || ''}`, [`${lp}.boss`]],
    ['treasures', `收藏品（${L.treasures.length}）`, [`${lp}.treasures`, `${lp}.hard`]],
  ]
  if (!SUBS.some(([k]) => k === layerTab)) layerTab = 'foes'
  out.append(el('div', { class: 'ed-subtabs', role: 'tablist' }, ...SUBS.map(([k, label, paths]) =>
    el('button', { type: 'button', role: 'tab', class: k === layerTab ? 'on' : '', 'data-path': paths.join('|'), text: label, onclick: () => { layerTab = k; renderMaps() } }))))
  if (layerTab === 'foes') {
    // 一次看一種怪物：上面一排選哪一種
    if (curFoe >= L.enemies.length) curFoe = Math.max(0, L.enemies.length - 1)
    const pick = el('div', { class: 'ed-tabs' })
    L.enemies.forEach((e, ei) => pick.append(el('button', { type: 'button', class: ei === curFoe ? 'on' : '', 'data-path': `${lp}.enemies[${ei}]`, text: `怪物 ${ei + 1}${isObj(e) && e.name ? `・${e.name}` : ''}`, onclick: () => { curFoe = ei; renderMaps() } })))
    out.append(pick, el('div', { class: 'ed-row' },
      el('button', { type: 'button', class: 'btn small', text: '加一種怪物', disabled: L.enemies.length >= MAX_ENEMIES, onclick: () => {
        L.enemies.push(newFoe(freeLocalId(`${m.id}-${li + 1}-mob`, usedIds('foe')), '怪物'))
        curFoe = L.enemies.length - 1
        markDirty()
        renderMaps()
      } }), el('span', { class: 'ed-note', text: `每層 1～${MAX_ENEMIES} 種，隨機出現` })))
    const e = L.enemies[curFoe]
    if (isObj(e)) {
      out.append(foeForm(e, `怪物 ${curFoe + 1}`, `m${mi}.${li}.e${curFoe}`, back, L.enemies.length > 1 ? () => {
        L.enemies.splice(curFoe, 1)
        markDirty()
        renderMaps()
      } : null))
    }
    return out
  }
  if (layerTab === 'boss') {
    out.append(foeForm(L.boss, '頭目', `m${mi}.${li}.boss`, back, null, true))
    return out
  }
  // 收藏品：1～4 個，各自選稀有度
  const tbox = el('div', { class: 'ed-sub', 'data-path': `${lp}.treasures` }, el('h3', { text: `收藏品（${L.treasures.length} 個，每層 1～${MAX_TREASURES} 個）` }),
    el('p', { class: 'ed-note', text: '挖到時先抽稀有度：這層有的話給那一個，沒有的話往下找最接近的，再沒有才往上找。' }))
  const removeTreasure = (ti) => () => {
    // 拿掉之前把沒選稀有度的固定下來，後面的才不會因為順序變了而變成別的稀有度
    L.treasures.forEach((t, k) => { if (isObj(t) && t.rarity === undefined) t.rarity = RARITY_KEYS[Math.min(3, k)] })
    L.treasures.splice(ti, 1)
    markDirty()
    renderMaps()
  }
  L.treasures.forEach((t, ti) => {
    if (isObj(t)) tbox.append(treasureForm(setPath(t, `${lp}.treasures[${ti}]`), { order: ti, onRemove: L.treasures.length > 1 ? removeTreasure(ti) : null }))
  })
  tbox.append(el('div', { class: 'ed-row' }, el('button', { type: 'button', class: 'btn small', text: '加一個收藏品', disabled: L.treasures.length >= MAX_TREASURES, onclick: () => {
    // 新的用還沒有的稀有度裡最低的那個
    const have = new Set(L.treasures.filter(isObj).map((t, k) => rarityOf(t, k)))
    const r = [0, 1, 2, 3].find((x) => !have.has(x))
    L.treasures.push({ id: freeLocalId(`${m.id}-${li + 1}-t${L.treasures.length + 1}`, usedIds('treasure')), name: `${RARITY_NAMES[r === undefined ? 0 : r]}收藏品`, rarity: RARITY_KEYS[r === undefined ? 0 : r] })
    markDirty()
    renderMaps()
  } })))
  // 困難以上才挖得到的
  const hard = el('input', { type: 'checkbox', checked: isObj(L.hard) })
  hard.addEventListener('change', () => {
    if (hard.checked) L.hard = { id: freeLocalId(`${m.id}-${li + 1}-hard`, usedIds('treasure')), name: '困難收藏品' }
    else delete L.hard
    markDirty()
    renderMaps()
  })
  tbox.append(el('label', { class: 'ed-inline' }, hard, '還有一個困難以上才挖得到的收藏品'))
  if (isObj(L.hard)) tbox.append(treasureForm(setPath(L.hard, `${lp}.hard`), { label: '困難' }))
  out.append(tbox)
  return out
}

/** 一隻怪物或頭目：id、名字、小知識、大小、動作。 */
function foeForm(e, title, keyBase, back, onRemove, boss) {
  return el('div', { class: 'ed-sub', 'data-path': PATHS.get(e) },
    el('div', { class: 'ed-row' }, el('h3', { text: `${title}：${e.name || e.id || ''}` }),
      onRemove ? el('button', { type: 'button', class: 'btn small danger', text: '拿掉這種怪物', onclick: onRemove }) : null),
    field('id', idIn(e, () => usedIds('foe', e.id)), '怪物、頭目的 id 整個造型包不能重複'),
    field('名字', textIn(e, 'name', { max: 16, required: true })),
    field('小知識', textIn(e, 'fact', { max: 200, multiline: true, placeholder: '圖鑑裡的介紹' })),
    field('大小', numIn(e, 'scale', 0.3, 3, { step: 0.1, int: false, placeholder: '1' }), boss ? '戰鬥畫面上放大幾倍（0.3～3），頭目通常大一點' : '戰鬥畫面上放大幾倍（0.3～3），沒填是 1'),
    animsCard(e, ENEMY_ACT_GROUPS, ['idle'], keyBase, 'monsters', back))
}

/**
 * 一個收藏品：稀有度、圖示、id、名字、小知識。label 是困難限定的（固定傳說，不能選）；
 * 一般的用 order（第幾個）算沒選稀有度時是什麼，onRemove 有給才有「拿掉」。
 */
function treasureForm(t, { label, order = 0, onRemove } = {}) {
  let head
  if (label) head = el('span', { class: 'ed-rarity', text: label })
  else {
    head = el('select', { class: 'ed-rarity-select', 'aria-label': '稀有度', 'data-path': `${PATHS.get(t)}.rarity` },
      ...RARITY_NAMES.map((n, k) => el('option', { value: String(k), text: n })))
    head.value = String(rarityOf(t, order))
    head.addEventListener('change', () => {
      t.rarity = RARITY_KEYS[Number(head.value)]
      markDirty()
    })
  }
  return el('div', { class: 'ed-treasure', 'data-path': PATHS.get(t) },
    head,
    iconBtn(t, 'icon'),
    el('div', { class: 'ed-treasure-fields' },
      el('div', { class: 'ed-row' }, idIn(t, () => usedIds('treasure', t.id)), textIn(t, 'name', { max: 16, required: true, placeholder: '名字' })),
      textIn(t, 'fact', { max: 200, multiline: true, placeholder: '小知識（圖鑑裡的介紹）' })),
    onRemove ? el('button', { type: 'button', class: 'btn small danger', text: '拿掉', onclick: onRemove }) : el('span'))
}
