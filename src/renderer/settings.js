'use strict'

const api = window.settingsAPI
let state = null

/** 角色縮圖的分區，照這個順序排。 */
const GROUPS = [
  { id: 'sky', name: '空中' },
  { id: 'water', name: '水裡' },
  { id: 'land', name: '地上' },
]

/**
 * 有哪些吉祥物，以及設定視窗上的說明。新增動物時在這裡加一筆（主程序的 MASCOTS 也要加），
 * group 是放在下拉選單的哪一區（GROUPS），沒寫的說明會用 DEFAULT_TEXT。
 */
const MASCOTS = [
  {
    id: 'crab',
    group: 'land',
    name: '螃蟹',
    roamOn: '沿著螢幕四周爬：爬上牆壁、倒掛在天花板上',
    roamOff: '關掉的話只在底下的工具列上橫著走',
    perchTitle: '爬到其他視窗上',
    perch: '爬到視窗正上方再跳下去，之後沿著視窗四周爬',
  },
  {
    id: 'bird',
    group: 'sky',
    name: '小鳥',
    roamOn: '在畫面上飛來飛去，累了就找地方停',
    roamOff: '關掉的話只在底下的工具列上走走跳跳',
    perchTitle: '停在其他視窗的標題列上',
    perch: '視窗移動時會跟著走，視窗關掉或被蓋住就飛走',
  },
  {
    id: 'bear',
    group: 'land',
    name: '台灣黑熊',
    roamOn: '沿著螢幕四周走：扒著牆往上爬，但不會倒掛',
    roamOff: '關掉的話只在底下的工具列上走',
    perchTitle: '爬到其他視窗上',
    perch: '從視窗側邊爬上去坐；沒被移動的視窗上還會冒出食物',
  },
  {
    id: 'spoonbill',
    group: 'sky',
    name: '黑面琵鷺',
    roamOn: '在畫面上飛來飛去，累了就找地方停',
    roamOff: '關掉的話只在底下的工具列上走走、用湯匙嘴掃來掃去',
    perchTitle: '停在其他視窗的標題列上',
    perch: '視窗移動時會跟著走，視窗關掉或被蓋住就飛走',
  },
  {
    id: 'turtle',
    group: 'water',
    name: '綠蠵龜',
    roamOn: '把整個畫面當成海慢慢游，累了回到工具列的淺水裡休息',
    roamOff: '關掉的話在工具列上爬，偶爾下到淺水裡游',
    noWindows: true, // 水生動物不會到其他視窗上
    perchTitle: '到其他視窗上',
    perch: '綠蠵龜是水生動物，不會到其他視窗上',
  },
  {
    id: 'salmon',
    group: 'water',
    name: '櫻花鉤吻鮭',
    roamOn: '把整個畫面當成溪流慢慢游，累了回到工具列的淺水裡',
    roamOff: '關掉的話在工具列的淺水裡游，偶爾跳出水面',
    noWindows: true,
    perchTitle: '到其他視窗上',
    perch: '櫻花鉤吻鮭是魚，不會到其他視窗上',
  },
  {
    id: 'dolphin',
    group: 'water',
    name: '台灣白海豚',
    roamOn: '把整個畫面當成海慢慢游，累了回到工具列的淺水裡',
    roamOff: '關掉的話在工具列的淺水裡游，偶爾噴水、跳出水面',
    noWindows: true,
    perchTitle: '到其他視窗上',
    perch: '台灣白海豚住在海裡，不會到其他視窗上',
  },
  {
    id: 'pangolin',
    group: 'land',
    name: '台灣穿山甲',
    roamOn: '沿著螢幕四周走：用爪子扒著牆往上爬，但不會倒掛',
    roamOff: '關掉的話只在底下的工具列上走',
    perchTitle: '爬到其他視窗上',
    perch: '從視窗側邊爬上去趴著；沒被移動的視窗上還會冒出白蟻窩',
  },
]

const DEFAULT_TEXT = {
  roamOn: '在整個畫面上活動',
  roamOff: '關掉的話只在底下的工具列上活動',
  perchTitle: '可以到其他視窗上',
  perch: '視窗移動時會跟著走，視窗關掉或被蓋住就離開',
}

// 造型包的角色（id 是「造型包:角色」）：目前只在工具列上走、不會到其他視窗上（docs/skins.md 第 5 階段才會更多）
const PACK_TEXT = {
  roamOn: '造型包的角色目前只會在工具列上走',
  roamOff: '造型包的角色目前只會在工具列上走',
  noWindows: true,
  perchTitle: '到其他視窗上',
  perch: '造型包的角色目前不會到其他視窗上',
}
const isPack = (id) => typeof id === 'string' && id.includes(':')
const packMascot = (id) => (state && state.packMascots || []).find((m) => m.id === id)
/** 造型包角色的說明：照移動方式和給了哪些圖（climb、hang、sit）說會做什麼。 */
function packText(id) {
  const name = (packMascot(id) || {}).name || ''
  const c = packChars.get(id)
  const a = (c && c.anims) || {}
  if (c && c.move === 'swim') {
    return c.aquatic
      ? { ...DEFAULT_TEXT, name, noWindows: true, roamOn: '把整個畫面當成海慢慢游，累了回到工具列的淺水裡', roamOff: a.leap ? '關掉的話在工具列的淺水裡游，偶爾跳出水面' : '關掉的話在工具列的淺水裡游', perchTitle: '到其他視窗上', perch: '這個角色一直待在水裡，不會到其他視窗上' }
      : { ...DEFAULT_TEXT, name, noWindows: true, roamOn: '把整個畫面當成海慢慢游，累了回到工具列的淺水裡休息', roamOff: '關掉的話在工具列上走，偶爾下到淺水裡游', perchTitle: '到其他視窗上', perch: '游的角色不會到其他視窗上' }
  }
  if (c && c.move === 'fly') {
    return { ...DEFAULT_TEXT, name, roamOn: '在畫面上飛來飛去，累了就找地方停', roamOff: '關掉的話只在底下的工具列上走走、飛一下', perchTitle: '停在其他視窗的標題列上', perch: '視窗移動時會跟著走，視窗關掉或被蓋住就飛走' }
  }
  if (!c || c.move !== 'walk' || !a.climb) return { ...DEFAULT_TEXT, ...PACK_TEXT, name, roamOn: '這個角色沒有爬牆的圖，只會在工具列上走', roamOff: '這個角色沒有爬牆的圖，只會在工具列上走' }
  return a.hang
    ? { ...DEFAULT_TEXT, name, roamOn: '沿著螢幕四周爬：爬上牆壁、倒掛在天花板上', roamOff: '關掉的話只在底下的工具列上走', perchTitle: '爬到其他視窗上', perch: '爬到視窗正上方再跳下去，之後沿著視窗四周爬' }
    : { ...DEFAULT_TEXT, name, roamOn: '沿著螢幕四周走：扒著牆往上爬，但不會倒掛', roamOff: '關掉的話只在底下的工具列上走', perchTitle: '爬到其他視窗上', perch: `從視窗側邊爬上去${a.sit ? '坐著' : '待著'}` }
}
const mascotText = (id) => (isPack(id) ? packText(id) : { ...DEFAULT_TEXT, ...(MASCOTS.find((m) => m.id === id) || {}) })

// 造型包的資料（畫縮圖用）：id → 角色（含動作）
const packChars = new Map()

const $ = (sel) => document.querySelector(sel)
const $$ = (sel) => Array.from(document.querySelectorAll(sel))

async function change(patch) {
  const res = await api.update(patch)
  // 不被接受的變更（例如吉祥物和小圖示同時關掉）：畫面還原成主程序的狀態
  render(res.state)
}

function render(next) {
  state = next
  const c = state.config

  $('#version').textContent = `v${state.version}`
  // 彩蛋的測試按鈕只有用 npm start 跑的時候才有
  $('#tab-test').hidden = !state.dev
  if (!state.dev && currentTab === 'test') showTab('mascot')

  for (const seg of $$('[data-key].seg, [data-key].choices')) {
    for (const b of seg.querySelectorAll('button')) {
      const on = String(c[seg.dataset.key]) === b.dataset.value
      b.classList.toggle('on', on)
      b.setAttribute('aria-pressed', String(on))
    }
  }

  for (const box of $$('input[type=checkbox][data-key]')) box.checked = !!c[box.dataset.key]

  buildPicker()
  renderMascots(c.mascot)
  renderContent()
  renderSkins()
  renderHello()
  renderSalmonEgg()
  $('#open-adventure').disabled = !c.rpgEnabled

  const scale = $('#scale')
  if (document.activeElement !== scale) scale.value = String(c.scale)
  renderScale()

  // 活動範圍：每種吉祥物共用同一個開關，說明跟著角色換
  const text = mascotText(c.mascot)
  $('#roam-desc').textContent = c.roamScreen ? text.roamOn : text.roamOff
  $('#perch-title').textContent = text.perchTitle
  $('#perch-desc').textContent = text.perch
  const perchRow = $('#perch-row')
  const perchOk = !!c.roamScreen && !text.noWindows // 水生動物不會到其他視窗上
  perchRow.style.opacity = perchOk ? '' : '0.45'
  perchRow.querySelector('input').disabled = !perchOk

  // 系統匣圖示一直都在（關掉只是收進 ^ 裡），所以兩個都可以關，一定找得到設定
  $('#showCrab-note').textContent = c.showTray ? '關掉的話只剩右下角的小圖示' : '關掉的話只剩右下角 ^ 裡面的小圖示'
  $('#showTray-note').textContent = '關掉的話小圖示會收進右下角的 ^ 裡面，點開 ^ 一樣找得到'

  const select = $('#display')
  const current = c.displayId === null ? (state.displays.find((d) => d.primary) || {}).id : c.displayId
  select.replaceChildren(
    ...state.displays.map((d) => {
      const o = document.createElement('option')
      o.value = String(d.id)
      o.textContent = d.label
      o.selected = d.id === current
      return o
    })
  )
  select.disabled = state.displays.length < 2

  renderRender(state.render)
  renderMetrics(state.metrics)
}

/** 彩蛋：鮭魚被黑熊吃掉後留下魚卵，孵化前鮭魚不能選，縮圖上顯示倒數。 */
function renderSalmonEgg() {
  const tile = $('#mascot .mascot[data-value="salmon"]')
  if (!tile) return
  const egg = state && state.config.salmonEgg
  const note = tile.querySelector('.mascot-note')
  if (!egg) {
    tile.disabled = false
    note.textContent = ''
    return
  }
  const left = Math.max(0, Math.ceil((egg.hatchAt - Date.now()) / 1000))
  tile.disabled = true
  note.textContent = `孵化中 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}
setInterval(renderSalmonEgg, 1000)

const RENDER_NAME = { cpu: '省 GPU（用 CPU 繪圖）', gpu: '用顯示卡繪圖' }

/** 繪圖方式的說明：這台電腦自動會選哪一種、為什麼，以及什麼情況建議換另一種。 */
function renderRender(r) {
  if (!r) return
  const why = r.cores >= r.minCores
    ? `這台電腦有 ${r.cores} 個邏輯核心，CPU 多用一點幾乎感覺不到，所以自動選「${RENDER_NAME.cpu}」。`
    : `這台電腦只有 ${r.cores} 個邏輯核心，改用 CPU 繪圖會比較吃力，所以自動選「${RENDER_NAME.gpu}」。`
  const lines = [
    why,
    '・省 GPU：GPU 大約再省一半，CPU 稍微多用一點，適合核心多的電腦、或打遊戲時想把顯示卡留給遊戲。',
    '・用顯示卡：CPU 用得最少，適合入門款筆電；用電池時覺得耗電也可以試試這個。',
  ]
  $('#render-now').textContent = `目前使用：${RENDER_NAME[r.active]}`
  $('#render-info').textContent = lines.join('\n')
  $('#relaunch-row').hidden = r.next === r.active
  $('#relaunch').textContent = `重新啟動，改用「${RENDER_NAME[r.next]}」`
}

function renderMetrics(m) {
  if (!m) return
  meter('cpu', m.cpu && m.cpu.load, m.cpu && m.cpu.temp)
  meter('gpu', m.gpu && m.gpu.load, m.gpu && m.gpu.temp)
  if (state) {
    state.metrics = m
    renderHello() // 打招呼的心情跟著負載變
  }
}

function meter(id, load, temp) {
  const has = (v) => v !== null && v !== undefined && !Number.isNaN(v)
  const value = has(load) ? `${Math.round(load)}%` : 'N/A'
  $(`#${id}-value`).textContent = has(temp) ? `${value} · ${Math.round(temp)}°C` : value
  const bar = $(`#${id}-bar`)
  const pct = has(load) ? Math.max(0, Math.min(100, load)) : 0
  bar.style.width = `${pct}%`
  // 跟吉祥物一樣：青色 → 紅色
  bar.style.setProperty('--hue', String(Math.round(186 - pct * 1.86)))
}

// ---------------------------------------------------------------- 打招呼

/** 標頭：目前的角色跟你打招呼，心情跟著負載變（負載是吉祥物「跟著誰動」選的那個）。 */
let helloId = null
function renderHello() {
  if (!state) return
  const id = state.config.mascot
  const thumbKey = `${id}|${isPack(id) ? !!mascotThumb(id, 46) : ''}`
  if (thumbKey !== helloId) {
    helloId = thumbKey
    const url = mascotThumb(id, 46)
    const img = $('#hello-img')
    img.hidden = !url
    if (url) img.src = url
  }
  const name = mascotText(id).name || ''
  const load = state.metrics && state.metrics.load
  const mood = !(load >= 0) ? '今天也一起加油！'
    : load < 25 ? '電腦很悠閒，我也慢慢晃～'
      : load < 70 ? '電腦在忙，我也跟著跑！'
        : '電腦好忙…我快跑不動了 💦'
  $('#hello-line').textContent = `嗨～我是${name}，${mood}`
}

// ---------------------------------------------------------------- 明亮／黑暗模式

// 'light'、'dark'，或 'system' 跟著 Windows 的設定；theme.js 在畫面出來前先讀同一個值套上去
const THEME_KEY = 'settings-theme'

function currentTheme() {
  const t = document.documentElement.dataset.theme
  return t === 'light' || t === 'dark' ? t : 'system'
}

function setTheme(t) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
  else delete document.documentElement.dataset.theme
  try { localStorage.setItem(THEME_KEY, t) } catch (_) { /* 存不了就算了，這次照樣切換 */ }
  renderTheme()
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

function renderTheme() {
  const t = currentTheme()
  for (const b of $$('[data-theme-choice]')) {
    const on = b.dataset.themeChoice === t
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
  }
  // 最上面的標題列（右上角的縮小、關閉按鈕）是主程序設的顏色，要告訴它現在實際是明亮還是黑暗
  const actual = t === 'system' ? (systemDark.matches ? 'dark' : 'light') : t
  if (api.setTitleBarTheme) api.setTitleBarTheme(actual)
}

for (const b of $$('[data-theme-choice]')) b.addEventListener('click', () => setTheme(b.dataset.themeChoice))
// 跟著 Windows 的時候，Windows 換了深淺色，標題列也要跟著換
systemDark.addEventListener('change', () => { if (currentTheme() === 'system') renderTheme() })
renderTheme()

// 視窗沒在使用時，自己畫的標題列文字變淡（右上角按鈕的符號由主程序處理）
window.addEventListener('blur', () => document.body.classList.add('inactive'))
window.addEventListener('focus', () => document.body.classList.remove('inactive'))

// ---------------------------------------------------------------- 分頁

// 吉祥物 / 小動作 / 系統（開發時多一頁測試）；記住上次開的是哪一頁，下次打開設定視窗直接回到那裡
const TAB_KEY = 'settings-tab'
let currentTab = 'mascot'

function showTab(id) {
  const tab = $(`[data-tab="${id}"]`)
  if (!tab || tab.hidden) id = 'mascot'
  currentTab = id
  for (const b of $$('[data-tab]')) {
    const on = b.dataset.tab === id
    b.classList.toggle('on', on)
    b.setAttribute('aria-selected', String(on))
    b.tabIndex = on ? 0 : -1
  }
  for (const p of $$('[data-panel]')) p.hidden = p.dataset.panel !== id
  try { localStorage.setItem(TAB_KEY, id) } catch (_) { /* 存不了就算了，下次從第一頁開始 */ }
}

for (const b of $$('[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab))
// 左右鍵切換分頁
$('.tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  const tabs = $$('[data-tab]').filter((b) => !b.hidden)
  const i = tabs.findIndex((b) => b.dataset.tab === currentTab)
  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
  showTab(next.dataset.tab)
  next.focus()
})

// ---------------------------------------------------------------- 事件

// 角色是一格一格的縮圖，由 MASCOTS 產生，依 GROUPS 分成空中、水裡、地上三排。
// 縮圖用吉祥物本身的畫法畫（跟右下角小圖示同一套 renderIcon），照螢幕縮放畫清楚一點
const THUMB = 46
function mascotThumb(id, size = THUMB) {
  const px = Math.round(size * Math.max(1, window.devicePixelRatio || 1))
  if (isPack(id)) {
    const c = packChars.get(id)
    if (!c) return null
    const a = c.anims.idle
    return window.SkinArt.icon(id.split(':')[0], a.sheet, a.frames[0], px) || null
  }
  try {
    if (id === 'crab') return window.CrabArt.renderIcon(px)
    if (id === 'bird') return window.BirdArt.renderIcon(px)
    return window.MascotArt[id].renderIcon(px)
  } catch (_) {
    return null // 畫不出來就只顯示名字
  }
}

function mascotTile(m) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'mascot'
  b.dataset.value = m.id
  b.setAttribute('role', 'radio')
  b.title = m.name
  const url = mascotThumb(m.id)
  if (url) {
    const img = document.createElement('img')
    img.src = url
    img.alt = ''
    img.width = THUMB
    img.height = THUMB
    b.append(img)
  }
  const name = document.createElement('span')
  name.className = 'mascot-name'
  name.textContent = m.name
  const note = document.createElement('span')
  note.className = 'mascot-note'
  b.append(name, note)
  b.addEventListener('click', () => {
    if (!b.disabled) change({ mascot: m.id })
  })
  return b
}

// 一類一排：左邊是分類名稱（空中、水裡、地上、造型包），右邊是這一類的角色
let pickerKey = ''
function buildPicker() {
  const packs = (state && state.packMascots) || []
  const key = JSON.stringify(packs) + '|' + packs.map((m) => !!mascotThumb(m.id)).join('')
  if (key === pickerKey) return
  pickerKey = key
  const groups = GROUPS.concat(packs.length ? [{ id: 'pack', name: '造型包' }] : [])
  $('#mascot').replaceChildren(...groups.map((g) => {
    const list = g.id === 'pack' ? packs.map((m) => ({ id: m.id, name: m.name })) : MASCOTS.filter((m) => m.group === g.id)
    if (!list.length) return null
    const row = document.createElement('div')
    row.className = 'mascot-group'
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', g.name)
    const label = document.createElement('span')
    label.className = 'mascot-group-name'
    label.textContent = g.name
    // 一排超過三隻（造型包可能很多個角色）：左邊的分類名稱跨過每一列，多的換到下一列右邊
    label.style.gridRow = `span ${Math.max(1, Math.ceil(list.length / 3))}`
    row.append(label, ...list.map(mascotTile))
    return row
  }).filter(Boolean))
  if (state) renderMascots(state.config.mascot)
}
buildPicker()

// ---------------------------------------------------------------- 造型包分頁：原本的地圖和角色

const thumbCache = new Map()
function cachedThumb(id) {
  if (!thumbCache.has(id)) thumbCache.set(id, mascotThumb(id, 38))
  return thumbCache.get(id)
}

/** 一張地圖一區：地圖的開關，底下是這張地圖的角色（按一下關掉、再按一下打開）。內容沒變就不重畫。 */
let contentKey = ''
function renderContent() {
  const ct = state.content
  const box = $('#content-list')
  if (!ct || !box) return
  const key = JSON.stringify([ct.regions, ct.hidden, state.config.hiddenMascots, state.config.hiddenRegions])
  if (key === contentKey) return
  contentKey = key
  const hidM = state.config.hiddenMascots
  const hidR = state.config.hiddenRegions
  const visible = ct.regions.flatMap((r) => r.mascots).filter((id) => !ct.hidden.mascots.includes(id))
  const nameOf = (id) => (MASCOTS.find((m) => m.id === id) || { name: id }).name
  const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  box.replaceChildren(...ct.regions.map((r) => {
    const regionOff = hidR.includes(r.id)
    const wrap = document.createElement('div')
    wrap.className = `content-region${regionOff ? ' off' : ''}`

    const label = document.createElement('label')
    label.className = 'check'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = !regionOff
    // 關掉這張地圖之後一隻都不剩的話不能關
    input.disabled = !regionOff && visible.every((id) => r.mascots.includes(id))
    input.addEventListener('change', () => change({ hiddenRegions: toggle(hidR, r.id) }))
    const text = document.createElement('span')
    const strong = document.createElement('strong')
    strong.textContent = r.name
    const small = document.createElement('small')
    small.textContent = regionOff ? '關掉了：地圖和角色都藏起來' : `${r.mascots.length} 隻角色・${r.mascots.map(nameOf).join('、')}`
    text.append(strong, small)
    label.append(input, text)

    const row = document.createElement('div')
    row.className = 'content-mascots'
    for (const id of r.mascots) {
      const on = !ct.hidden.mascots.includes(id)
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `content-mascot${on ? ' on' : ''}`
      b.setAttribute('aria-pressed', String(on))
      b.disabled = regionOff || (on && visible.length === 1) // 最後一隻不能關
      b.title = regionOff ? '地圖關掉了' : on ? (visible.length === 1 ? '至少要留一隻角色' : '按一下藏起來') : '按一下打開'
      const url = cachedThumb(id)
      if (url) {
        const img = document.createElement('img')
        img.src = url
        img.alt = ''
        img.width = 38
        img.height = 38
        b.append(img)
      }
      const name = document.createElement('span')
      name.textContent = nameOf(id)
      const note = document.createElement('small')
      note.textContent = on ? '顯示' : '藏起來'
      b.append(name, note)
      b.addEventListener('click', () => change({ hiddenMascots: toggle(hidM, id) }))
      row.append(b)
    }
    wrap.append(label, row)
    return wrap
  }))
}

// ---------------------------------------------------------------- 造型包分頁：裝好的造型包

function fmtBytes(n) {
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

let skinKey = ''
function renderSkins() {
  const sk = state.skins
  const box = $('#skin-list')
  if (!sk || !box) return
  $('#skin-restart').hidden = !sk.changed
  const key = JSON.stringify(sk.list)
  if (key === skinKey) return
  skinKey = key
  if (!sk.list.length) {
    const empty = document.createElement('p')
    empty.className = 'hint'
    empty.textContent = '還沒有裝任何造型包。'
    box.replaceChildren(empty)
    return
  }
  box.replaceChildren(...sk.list.map((p) => {
    const item = document.createElement('div')
    item.className = `skin-item${p.ok ? '' : ' bad'}${p.enabled ? '' : ' off'}`
    const label = document.createElement('label')
    label.className = 'check'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = p.enabled
    input.disabled = !p.ok
    input.addEventListener('change', () => {
      const list = state.config.disabledPacks.filter((x) => x !== p.id)
      change({ disabledPacks: input.checked ? list : [...list, p.id] })
    })
    const text = document.createElement('span')
    const strong = document.createElement('strong')
    strong.textContent = p.name
    const small = document.createElement('small')
    const parts = [p.author ? `作者：${p.author}` : '', `${p.maps} 張地圖`, `${p.characters} 個角色`, p.bytes ? fmtBytes(p.bytes) : '']
    // 狀態：有問題、這次有沒有載入
    const status = !p.ok ? '⚠️ 有問題，沒有載入' : p.enabled && !p.loaded ? '重新啟動後載入' : !p.enabled && p.loaded ? '重新啟動後停用' : p.enabled ? '使用中' : '停用'
    small.textContent = `${parts.filter(Boolean).join('・')}・${status}`
    text.append(strong, small)
    label.append(input, text)
    const del = document.createElement('button')
    del.type = 'button'
    del.className = 'btn small danger'
    del.textContent = '刪掉'
    del.addEventListener('click', async () => {
      const res = await api.removeSkin(p.id)
      if (res.state) render(res.state)
    })
    const head = document.createElement('div')
    head.className = 'skin-head'
    head.append(label, del)
    item.append(head)
    // 有問題的列出哪裡不對（最多 6 條）
    const msgs = (p.ok ? [] : p.errors).concat(p.warnings || []).slice(0, 6)
    if (msgs.length) {
      const ul = document.createElement('ul')
      ul.className = 'skin-errors'
      for (const m of msgs) {
        const li = document.createElement('li')
        li.textContent = m
        ul.append(li)
      }
      item.append(ul)
    }
    return item
  }))
}

$('#skin-import').addEventListener('click', async () => {
  const res = await api.importSkin()
  const out = $('#skin-result')
  if (res.canceled) out.textContent = ''
  else if (res.ok) out.textContent = `${res.replaced ? '換成新版的' : '匯入了'}「${(res.info && res.info.name) || res.id}」，重新啟動後生效。`
  else out.textContent = `沒有匯入：${(res.errors || []).slice(0, 3).join('；')}${(res.errors || []).length > 3 ? '…' : ''}`
  if (res.state) render(res.state)
})
$('#skin-folder').addEventListener('click', () => api.openSkinFolder())
$('#skin-relaunch').addEventListener('click', () => api.relaunch())

/** 角色縮圖：選到的那一格亮起來。 */
function renderMascots(id) {
  // 「造型包」分頁關掉的角色不顯示；一排都關掉就整排藏起來
  const hidden = (state.content && state.content.hidden.mascots) || []
  for (const b of $$('#mascot .mascot')) b.hidden = hidden.includes(b.dataset.value)
  for (const row of $$('#mascot .mascot-group')) row.hidden = !row.querySelector('.mascot:not([hidden])')
  for (const b of $$('#mascot .mascot')) {
    const on = b.dataset.value === id
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
    b.tabIndex = on ? 0 : -1
  }
}

// 方向鍵在角色之間移動、直接選起來（跟單選按鈕一樣）
$('#mascot').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
  if (!step) return
  e.preventDefault()
  const tiles = $$('#mascot .mascot')
  let i = tiles.findIndex((b) => b.classList.contains('on'))
  for (let n = 0; n < tiles.length; n++) {
    i = (i + step + tiles.length) % tiles.length
    if (!tiles[i].disabled) break
  }
  tiles[i].focus()
  tiles[i].click()
})

for (const seg of $$('[data-key].seg, [data-key].choices')) {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]')
    if (!b) return
    change({ [seg.dataset.key]: b.dataset.value })
  })
}

for (const box of $$('input[type=checkbox][data-key]')) {
  box.addEventListener('change', () => change({ [box.dataset.key]: box.checked }))
}

/** 大小的滑桿：右邊的百分比，和軌道左邊填色到哪裡（settings.css 的 --fill）。 */
function renderScale() {
  const scale = $('#scale')
  const v = Number(scale.value)
  const min = Number(scale.min)
  const max = Number(scale.max)
  scale.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`)
  $('#scale-out').textContent = `${Math.round(v * 100)}%`
}

const scale = $('#scale')
scale.addEventListener('input', () => {
  renderScale()
  change({ scale: Number(scale.value) })
})

$('#display').addEventListener('change', (e) => change({ displayId: Number(e.target.value) }))
$('#temp-help').addEventListener('click', () => api.temperatureHelp())
$('#open-adventure').addEventListener('click', () => api.openAdventure())
for (const b of $$('[data-egg]')) b.addEventListener('click', () => api.testEgg(b.dataset.egg))
$('#quit').addEventListener('click', () => api.quit())
$('#relaunch').addEventListener('click', () => api.relaunch())

api.onState(render)
api.onMetrics(renderMetrics)
if (api.packs) {
  api.packs().then((packs) => {
    for (const p of packs || []) for (const c of p.characters) packChars.set(c.id, c)
    window.SkinArt.setPacks(packs || [], api.skinSheet, () => {
      if (!state) return
      buildPicker()
      renderHello()
    })
    if (state) render(state)
  }).catch(() => {})
}

api.get().then((s) => {
  render(s)
  let saved = 'mascot'
  try { saved = localStorage.getItem(TAB_KEY) || 'mascot' } catch (_) { /* 讀不到就從第一頁開始 */ }
  showTab(saved)
  $('.scroll').scrollTop = 0
})
