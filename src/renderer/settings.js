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

// 造型包的角色（id 是「造型包:角色」）還沒載入資料、或沒有爬牆的圖時的說明（docs/skins.md「解鎖的動作」）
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
  $('#panel-monitor').classList.toggle('no-history', !c.showHistory)
  drawHistory() // 剛打開的圖要量到大小才畫得出來

  buildPicker()
  renderMascots(c.mascot)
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
  const F = window.Format
  const cpu = m.cpu || {}
  const gpu = m.gpu || {}
  const mem = m.mem || {}
  // 最上面：CPU、GPU 兩條長條
  meter('cpu', cpu.load, F.temp(cpu.temp))
  meter('gpu', gpu.load, F.temp(gpu.temp))
  // 監控分頁：每一項的數字（底下的歷史圖見 drawHistory）
  $('#m-cpu-value').textContent = loadText(cpu.load, F.temp(cpu.temp))
  $('#m-gpu-value').textContent = loadText(gpu.load, F.temp(gpu.temp))
  $('#m-mem-value').textContent = loadText(mem.load, mem.total ? F.usedOfTotal(mem.used, mem.total) : null)
  // 顯示卡記憶體只有獨立顯卡才有，一張一列，內顯整個藏起來；底下寫是哪一張顯示卡
  const vram = Array.isArray(gpu.vram) ? gpu.vram : []
  for (let i = 0; i < VRAM_ROWS; i++) {
    const v = vram[i]
    $(`#vram${i}-stat`).hidden = !v
    if (!v) continue
    $(`#m-vram${i}-value`).textContent = loadText(F.percentOf(v.used, v.total), F.usedOfTotal(v.used, v.total))
    const name = $(`#m-vram${i}-name`)
    name.textContent = v.name
    name.hidden = !v.name
  }
  const net = m.net || {}
  const noNet = !F.has(net.down) && !F.has(net.up)
  $('#net-down').textContent = noNet ? 'N/A' : `↓ ${F.netSpeed(net.down)}`
  $('#net-up').textContent = noNet ? '' : `↑ ${F.netSpeed(net.up)}`
  // 電池：桌機沒有，整張卡片藏起來
  const battery = F.battery(m.battery)
  $('#battery-card').hidden = !battery
  if (battery) $('#battery-value').textContent = battery
  renderTopCpu(Array.isArray(m.topCpu) ? m.topCpu : [])
  if (state) {
    state.metrics = m
    renderHello() // 打招呼的心情跟著負載變
  }
}

/**
 * 最吃 CPU 的三個程式：固定三列、名字在左、百分比在右；名字太長只截名字（滑鼠移上去看全名），
 * 列數不變，卡片的高度才不會跟著跳。
 */
const topCells = Array.from({ length: 3 }, () => {
  const cell = document.createElement('li')
  const name = document.createElement('span')
  const pct = document.createElement('span')
  name.className = 'top-name'
  pct.className = 'top-pct'
  cell.append(name, pct)
  $('#top-list').append(cell)
  return { cell, name, pct }
})

function renderTopCpu(top) {
  topCells.forEach((c, i) => {
    const p = top[i]
    const name = p ? p.name : i === 0 ? '—' : ''
    const pct = p ? window.Format.percent(p.cpu) : ''
    if (c.name.textContent === name && c.pct.textContent === pct) return
    c.name.textContent = name
    c.pct.textContent = pct
    c.cell.title = p ? `${name} ${pct}` : ''
  })
}

/** 使用率，後面可以再接一段（溫度、用了幾 GB）：「54% · 17.1 / 31.6 GB」。 */
function loadText(load, extra) {
  const value = window.Format.percent(load)
  return extra ? `${value} · ${extra}` : value
}

/** 最上面的一條長條：右邊是使用率和溫度。 */
function meter(id, load, extra) {
  const F = window.Format
  $(`#${id}-value`).textContent = loadText(load, extra)
  const bar = $(`#${id}-bar`)
  const pct = F.has(load) ? Math.max(0, Math.min(100, load)) : 0
  bar.style.width = `${pct}%`
  // 跟吉祥物一樣：青色 → 紅色
  bar.style.setProperty('--hue', String(Math.round(186 - pct * 1.86)))
}

// ---------------------------------------------------------------- 負載歷史圖

/**
 * 監控分頁每一項底下最近 5 分鐘的小折線圖（畫法在 history-chart.js）。
 * 打開視窗時跟主程序拿這 5 分鐘的點，之後主程序每秒送一個新的點來；不在監控分頁、關著設定、視窗縮小時不畫。
 */
const HC = window.HistoryChart
let historyPoints = []

// 顯示卡記憶體的列：HTML 裡只寫了第一張（vram0），其他張照著複製（跟 metrics.js 的 VRAM_MAX 一樣多）
const VRAM_ROWS = 3
for (let i = VRAM_ROWS - 1; i >= 1; i--) {
  const row = $('#vram0-stat').cloneNode(true)
  row.id = `vram${i}-stat`
  for (const el of row.querySelectorAll('[id]')) el.id = el.id.replace('vram0', `vram${i}`)
  $('#vram0-stat').after(row)
}

const percentChart = (id, key) => ({
  id,
  lines: [{ key, color: '--spark-1' }],
  max: 100,
  tip: (p) => window.Format.percent(p[key]),
})

const historyCharts = [
  percentChart('cpu', 'cpu'),
  percentChart('gpu', 'gpu'),
  percentChart('mem', 'mem'),
  ...Array.from({ length: VRAM_ROWS }, (_, i) => percentChart(`vram${i}`, `vram${i}`)),
  {
    id: 'net',
    lines: [{ key: 'down', color: '--spark-1' }, { key: 'up', color: '--spark-2' }],
    max: null, // 跟著這 5 分鐘最快的那一秒調整
    floor: 125000, // 最少 1 Mbps
    unit: 8, // 資料是位元組、顯示是位元
    maxLabel: (max) => window.Format.netSpeed(max),
    tip: (p) => `↓ ${window.Format.netSpeed(p.down)}　↑ ${window.Format.netSpeed(p.up)}`,
  },
].map((c) => ({ ...c, canvas: $(`#${c.id}-spark`), hoverT: null, hoverX: null }))

function drawHistory() {
  if (!state || !state.config.showHistory || document.hidden || currentTab !== 'monitor') return
  const now = Date.now()
  let hovered = null
  for (const chart of historyCharts) {
    if (!chart.canvas.offsetParent) continue // 藏起來的（例如內顯沒有顯示卡記憶體）不畫
    chart.hoverT = chart.hoverX === null ? null : HC.timeAt(chart.canvas, chart.hoverX, now)
    HC.draw(chart, historyPoints, now)
    if (chart.hoverT !== null) hovered = chart
  }
  renderHistoryTip(hovered, now)
}

/** 滑鼠對到的那一秒：數值在前，幾秒前在後；提示放在滑鼠右下，碰到視窗右邊就往左放。 */
function renderHistoryTip(chart, now) {
  const tip = $('#spark-tip')
  const p = chart && historyPoints.length ? HC.nearest(historyPoints, chart.hoverT) : null
  tip.hidden = !p
  if (!p) return
  tip.querySelector('strong').textContent = chart.tip(p)
  tip.querySelector('small').textContent = HC.ago(now - p.t)
  const r = chart.canvas.getBoundingClientRect()
  const left = Math.min(chart.hoverX + 12, window.innerWidth - tip.offsetWidth - 8)
  tip.style.left = `${Math.max(8, left)}px`
  tip.style.top = `${r.bottom + 6}px`
}

for (const chart of historyCharts) {
  chart.canvas.addEventListener('pointermove', (e) => {
    chart.hoverX = e.clientX
    drawHistory()
  })
  chart.canvas.addEventListener('pointerleave', () => {
    chart.hoverX = null
    drawHistory()
  })
}

api.history().then((points) => {
  historyPoints = Array.isArray(points) ? points : []
  drawHistory()
})
api.onHistoryPoint((point) => {
  historyPoints.push(point)
  while (historyPoints.length && point.t - historyPoints[0].t > HC.SPAN_MS) historyPoints.shift()
  drawHistory()
})
window.addEventListener('resize', drawHistory)
document.addEventListener('visibilitychange', drawHistory)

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
  // 兩段各自不拆開：放不下的時候從逗號後面換行（每次數值更新都會進來，字一樣就不動）
  const line = $('#hello-line')
  const texts = [`嗨～我是${name}，`, mood]
  if (line.textContent === texts.join('')) return
  const parts = texts.map((text) => {
    const span = document.createElement('span')
    span.textContent = text
    return span
  })
  line.replaceChildren(...parts)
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
  if (id === 'monitor') drawHistory() // 分頁藏著的時候圖量不到大小，切過來才畫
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

// 造型包（裝新的、啟用停用、關掉原本的地圖和角色、編輯器）在另一個視窗
$('#open-skins').addEventListener('click', () => api.openSkinEditor())

/** 角色縮圖：選到的那一格亮起來。 */
function renderMascots(id) {
  // 造型包視窗關掉的角色不顯示；一排都關掉就整排藏起來
  const hidden = (state.content && state.content.hidden.mascots) || []
  for (const b of $$('#mascot .mascot')) b.hidden = hidden.includes(b.dataset.value)
  for (const row of $$('#mascot .mascot-group')) row.hidden = !row.querySelector('.mascot:not([hidden])')
  // 看得到的第一排上面不畫分隔線（前面幾排都藏起來的時候，例如原本的角色全部關掉）
  const rows = $$('#mascot .mascot-group')
  const first = rows.find((r) => !r.hidden)
  for (const row of rows) row.classList.toggle('first', row === first)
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
