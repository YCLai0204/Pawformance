'use strict'

/**
 * 冒險視窗（企劃見 docs/rpg.md 的「冒險視窗」）。遊戲本身在主程序跑（src/main/rpg/），
 * 這裡只負責顯示：主程序每秒左右送一次狀態（rpg:state），按鈕呼叫 rpgAPI.act 讓主程序去做。
 * 畫面用字串組出來，跟上一次一樣就不動 DOM，捲動位置、滑鼠停的位置才不會一直被打斷。
 */

const api = window.rpgAPI
const D = window.RpgData
const Art = window.RpgArt

let S = null                 // 主程序送來的狀態（engine.js 的 view() 再加上幾個欄位）
let tab = 'char'
const ui = {
  apAdd: {},                 // 能力值：按了「＋」還沒按「確定」的點數 { str: 2, ... }
  apAddFor: null,            // 上面那些是哪一隻的（換角色就清掉）
  apPreview: null,           // 加完之後的數值（主程序算的預覽）：{ key, stats }
  bagGroup: 'all',           // 'all' 全部 | 'excl' 專屬 | 'acc' 通用
  bagWho: '',                // 專屬：哪一隻；通用：哪張地圖
  bookRegion: null,          // 圖鑑看哪張地圖（沒選就是現在這隻的地圖）
  modal: null,               // 開著的小視窗：{ kind, id, ... }
  cleanup: { maxRarity: 0, weaker: false, otherRegion: false },
  exped: {},                 // 探險分頁每隻選的：{ dest: 'follow' | '輪次-層', hours }
  tradeRegion: null,         // 兌換：換哪張地圖的材料（沒選就是現在這隻的地圖）
  tradeWho: null,            // 兌換：裝備給誰（沒選就是桌面上這隻）
  tradeSlot: 'weapon',       // 兌換：裝備換哪一格 'weapon' | 'armor' | 'acc'
  tradeExpWho: null,         // 兌換：經驗給誰
}

const $ = (sel) => document.querySelector(sel)
const $$ = (sel) => Array.from(document.querySelectorAll(sel))

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

/**
 * 內容一樣就不重設，避免畫面一直重畫。
 * CSP 不准 HTML 裡寫 style="…"，放進去之後再用 JS 設：進度條的寬度寫在 data-w（百分比），
 * 沒有背景圖的縮圖寫 data-bg（上、中、地面三個顏色，畫成跟戰鬥畫面一樣的漸層），
 * 選層按鈕一排幾個寫 data-cols。
 */
function setHTML(el, html) {
  if (el._html === html) return
  el._html = html
  el.innerHTML = html
  for (const b of el.querySelectorAll('[data-w]')) b.style.width = `${Math.max(0, Math.min(100, Number(b.dataset.w) || 0))}%`
  for (const b of el.querySelectorAll('[data-bg]')) {
    const [top, mid, ground] = b.dataset.bg.split(',')
    b.style.background = `linear-gradient(${top}, ${mid} 84%, ${ground} 84%)`
  }
  for (const b of el.querySelectorAll('[data-cols]')) b.style.setProperty('--cols', b.dataset.cols)
}

// ---------------------------------------------------------------- 格式

function statText(stat, value) {
  const def = D.STATS[stat] || { name: stat, unit: '' }
  const v = def.unit === '%' ? (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '') : Math.round(value)
  return `${def.name} +${v}${def.unit}`
}

function pct(v) {
  return `${(Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '')}%`
}

function mmss(sec) {
  sec = Math.max(0, Math.round(sec))
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

/** 探險的倒數：一小時以上寫成 2:05:09。 */
function hms(sec) {
  sec = Math.max(0, Math.round(sec))
  const h = Math.floor(sec / 3600)
  return h ? `${h}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}` : mmss(sec)
}

function stars(n) {
  return n > 0 ? `<span class="stars" title="轉生 ${n} 次">${'★'.repeat(n)}</span>` : ''
}

const rname = (r) => D.RARITIES[r].name
const mname = (id) => D.MASCOTS[id].name

function itemName(it) {
  return `${it.name}${it.plus ? ` +${it.plus}` : ''}`
}

function itemOwnerText(it) {
  return it.kind === 'acc' ? `通用・${D.REGIONS[it.region].series}` : `${mname(it.owner)}專屬・${it.kind === 'weapon' ? '武器' : '護身'}`
}

const SLOT_NAME = { weapon: '專屬・武器', armor: '專屬・護身', acc1: '通用・飾品 1', acc2: '通用・飾品 2' }

// ---------------------------------------------------------------- 圖

const thumbs = new Map()
function mascotThumb(id, size) {
  const key = `${id}|${size}`
  if (thumbs.has(key)) return thumbs.get(key)
  const px = Math.round(size * Math.max(1, window.devicePixelRatio || 1))
  // 造型包的角色：站著那個動作的第一格（SkinArt 自己快取；圖還沒載入是空的，載入好會重畫）
  const def = D.MASCOTS[id]
  if (def && def.pack) {
    const a = def.anims.idle
    return SkinArt.icon(def.pack, a.sheet, a.frames[0], px)
  }
  let url = ''
  try {
    if (id === 'crab') url = window.CrabArt.renderIcon(px)
    else if (id === 'bird') url = window.BirdArt.renderIcon(px)
    else url = window.MascotArt[id].renderIcon(px)
  } catch (_) { /* 畫不出來就不放圖 */ }
  thumbs.set(key, url)
  return url
}

const dpr = () => Math.max(1, window.devicePixelRatio || 1)
// 造型包的東西用造型包的圖（SkinArt）；造型包沒給圖示的，用原本的畫法代替
const PACK_TREASURE_FALLBACK = { shape: 'jade', c: ['#c9ccd3', '#ffffff'] }
function enemyIcon(id, size) {
  const art = D.ENEMIES[id].art
  if (art.pack) {
    const a = art.anims.idle
    return SkinArt.icon(art.pack, a.sheet, a.frames[0], Math.round(size * dpr()))
  }
  return Art.icon('enemy', art, Math.round(size * dpr()))
}
function treasureIcon(id, size, silhouette) {
  const art = D.TREASURES[id].art
  if (art.pack && art.icon) return SkinArt.icon(art.pack, art.icon.sheet, art.icon.frame, Math.round(size * dpr()), silhouette)
  return Art.icon('treasure', art.pack ? PACK_TREASURE_FALLBACK : art, Math.round(size * dpr()), silhouette ? { silhouette } : {})
}
function gearIcon(it, size) {
  const px = Math.round(size * dpr())
  const reg = D.REGIONS[it.region]
  // 專屬裝備：那個角色每一層的圖；飾品：那張地圖每一層的圖
  // 圖示固定 5 個，照這一層的深度對過去（層數不是 5 的造型包地圖，見 rpg-data.js 的 gearTier）
  const tier = D.gearTier(it.region, it.layer)
  const ic = it.kind === 'acc'
    ? reg && reg.accIcons && reg.accIcons[tier]
    : D.MASCOTS[it.owner] && D.MASCOTS[it.owner][it.kind] && D.MASCOTS[it.owner][it.kind].icons && D.MASCOTS[it.owner][it.kind].icons[tier]
  const pack = it.kind === 'acc' ? reg && reg.pack : D.MASCOTS[it.owner] && D.MASCOTS[it.owner].pack
  if (pack && ic) return SkinArt.icon(pack, ic.sheet, ic.frame, px)
  // 沒給圖：照造型包地圖借的天空／大地／水域畫
  return Art.icon('gear', reg && reg.base ? { ...it, region: reg.base } : it, px)
}
/** 材料 id → { 圖示、借哪一種原本的材料的畫法 }（造型包的材料 id 是「地圖 id:common / rare」）。 */
function matIcon(id, size) {
  const px = Math.round(size * dpr())
  for (const r of D.REGION_ORDER) {
    const reg = D.REGIONS[r]
    if (!reg.pack) continue
    for (const k of ['common', 'rare']) {
      if (reg.materials[k].id !== id) continue
      const ic = reg.materials[k].icon
      if (ic) return SkinArt.icon(reg.pack, ic.sheet, ic.frame, px)
      return Art.icon('material', D.REGIONS[reg.base].materials[k].id, px)
    }
  }
  return Art.icon('material', id, px)
}

function img(url, size, alt = '') {
  return url ? `<img src="${url}" width="${size}" height="${size}" alt="${esc(alt)}" />` : ''
}

// ---------------------------------------------------------------- 動作

async function act(name, ...args) {
  // 戰鬥播到一半自己動手做別的事（換層、改設定…）：先把結果放出來，不然按了畫面不會變。
  // 切到背包、圖鑑自動送的「看過了」不算
  if (hold && name !== 'challengeBoss' && name !== 'markSeen') reveal()
  const res = await api.act(name, ...args)
  if (res && res.state) apply(res.state)
  if (res && res.ok === false && res.reason) toast(res.reason)
  return res
}

let toastTimer = null
function toast(text) {
  let el = $('#toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'toast'
    el.className = 'chip warn'
    el.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:20;background:var(--card)'
    document.body.append(el)
  }
  el.textContent = text
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.hidden = true }, 2200)
}

// ---------------------------------------------------------------- 標頭

function me() {
  return S.mascots[S.active]
}

/** 看得到的角色和地圖（設定的「造型包」分頁可以一個一個關；材料、背包、圖鑑的總數照樣算全部的）。 */
const vMascots = () => (S.visible ? S.visible.mascots : D.MASCOT_ORDER)
const vRegions = () => (S.visible ? S.visible.regions : D.REGION_ORDER)

/**
 * 倒數（休息、下一隻敵人、下一次挖到）：主程序每 5 秒才送一次狀態，中間這邊自己每秒扣，
 * 數字才會一秒一秒跑，不會一次跳 5 秒。
 */
let stateAt = performance.now()
function left(sec) {
  return Math.max(0, sec - (performance.now() - stateAt) / 1000)
}

/** 還沒看過的新東西：背包的新裝備、圖鑑新挖到的收藏品。 */
function unseen() {
  const gear = S.bag.filter((x) => x.isNew).length + S.pending.filter((x) => x.isNew).length
  const book = (S.newTreasures || []).length
  return { gear, book, total: gear + book }
}

/** 現在戴的稱號：自己選的；「自動」是集滿現在這張地圖就戴那張地圖的收藏家（跟以前一樣）。 */
function wornTitle() {
  const t = S.settings.title
  if (t === 'none') return ''
  if (t && t !== 'auto') {
    const a = D.ACHIEVEMENTS.find((x) => x.id === t)
    return a && S.achievements[t] ? a.title : ''
  }
  return S.completed[S.region] === D.MAPS[S.region].length ? D.REGIONS[S.region].title : ''
}

function renderHero() {
  const id = S.active
  const m = me()
  const reg = D.REGIONS[S.region]
  const p = m.prog
  const layer = D.MAPS[S.region][p.layer]
  const worn = wornTitle()
  const title = worn ? `<button type="button" class="chip good" data-action="tab-ach" title="點一下換稱號">🏅 ${esc(worn)}</button>` : ''
  const expPct = m.need ? (m.exp / m.need) * 100 : 100
  const hpPct = (m.hp / m.stats.maxHp) * 100
  const rest = left(m.restT)
  let state
  if (!S.enabled) state = '<span class="chip warn">冒險模式關著</span>'
  else if (rest > 0) state = `<span class="chip warn">💤 休息中 ${mmss(rest)}</span>`
  else state = '<span class="chip good">冒險中</span>'
  const mult = { idle: 1, active: 1.25, typing: 1.5, game: 1.5 }[S.activity] || 1

  // 頭像是 canvas，每一格由 drawAvatar 畫（會眨眼、輕輕呼吸）

  setHTML($('#hero-info'), `
    <div class="hero-name">${esc(mname(id))}<span class="lv">Lv.${m.level}</span>${stars(m.rebirths)} ${title}</div>
    <div class="hero-sub">${esc(reg.name)}・${esc(D.cycleName(p.cycle))}・第 ${p.layer + 1} 層「${esc(layer.name)}」</div>
    <div class="bars">
      <span>經驗</span><span class="bar"><span data-w="${expPct.toFixed(1)}"></span></span>
      <span class="bar-num">${m.need ? `${Math.floor(m.exp).toLocaleString()} / ${m.need.toLocaleString()}` : '等級上限'}</span>
      <span>體力</span><span class="bar hp"><span data-w="${hpPct.toFixed(1)}"></span></span>
      <span class="bar-num">${Math.round(m.hp)} / ${Math.round(m.stats.maxHp)}</span>
    </div>`)
  setHTML($('#hero-status'), `
    ${state}
    ${S.enabled ? expedChip() : ''}
    <span class="chip" title="前線拿經驗的速度跟著你在做什麼">${esc(S.activityName || '')} ×${mult}${m.expBonus > 1 ? `・轉生 ×${m.expBonus.toFixed(2)}` : ''}</span>`)

  // 有新東西還沒看：吉祥物右下角的數字
  const u = unseen()
  const badge = $('#hero-badge')
  badge.hidden = !u.total
  badge.textContent = u.total > 99 ? '99+' : String(u.total)
  const parts = [u.gear ? `${u.gear} 件新裝備` : '', u.book ? `${u.book} 個新收藏品` : ''].filter(Boolean)
  $('#hero-pic').title = parts.length ? `有 ${parts.join('、')}，點一下去看` : `${mname(id)}`
  $('#off-banner').hidden = !!S.enabled
  $('#bag-dot').hidden = !(S.bagAlert || u.gear || S.pending.length)
  $('#book-dot').hidden = !u.book
  $('#char-dot').hidden = !(m.apInfo.free > 0)
  $('#tab-dev').hidden = !S.dev
}

// ---------------------------------------------------------------- 左上角的頭像

/** 頭像用的姿勢：每隻的縮圖姿勢（pose 'icon'）；黑面琵鷺跟縮圖一樣稍微轉頭。 */
const avatarOpts = (id) => ({ pose: 'icon', detail: 'high', shadow: false, look: id === 'spoonbill' ? 0.35 : 0 })

/** 每隻吉祥物縮圖姿勢的範圍（scale 1 的座標），量一次就記起來，用來把牠放在圓框正中間。 */
const avatarFit = new Map()
function avatarBounds(id) {
  if (avatarFit.has(id)) return avatarFit.get(id)
  let box = null
  try {
    const N = 260
    const c = document.createElement('canvas')
    c.width = N
    c.height = N
    const x = c.getContext('2d', { willReadFrequently: true })
    x.translate(N / 2, N / 2)
    drawFn(id)(x, { scale: 1, ...avatarOpts(id) })
    const d = x.getImageData(0, 0, N, N).data
    let l = N, r = -1, t = N, b = -1
    for (let y = 0; y < N; y++) {
      for (let i = 0; i < N; i++) {
        if (d[(y * N + i) * 4 + 3] > 10) {
          if (i < l) l = i
          if (i > r) r = i
          if (y < t) t = y
          if (y > b) b = y
        }
      }
    }
    if (r >= l) box = { l: l - N / 2, r: r + 1 - N / 2, t: t - N / 2, b: b + 1 - N / 2 }
  } catch (_) { /* 量不出來就不畫 */ }
  avatarFit.set(id, box)
  return box
}

const avatar = { last: 0, t: 0, blinkT: 2 }

/** 畫左上角的頭像：用桌面上的畫法，偶爾眨眼、輕輕呼吸（減少動態效果時只眨眼）。 */
function drawAvatar(now) {
  const cv = $('#hero-img')
  if (!cv || !S) return
  const px = Math.round(60 * dpr()) // 圓框 72px 扣掉內距和框線，裡面是 60px
  if (cv.width !== px) {
    cv.width = px
    cv.height = px
  }
  const dt = Math.min(0.1, (now - avatar.last) / 1000)
  avatar.last = now
  avatar.t += dt
  avatar.blinkT -= dt
  if (avatar.blinkT < 0) avatar.blinkT = rand(2.5, 5.5)
  const id = S.active
  const x = cv.getContext('2d')
  x.setTransform(1, 0, 0, 1, 0, 0)
  x.clearRect(0, 0, px, px)
  // 造型包的角色：播站著的動作，照比例放進圓框
  const sdef = D.MASCOTS[id]
  if (sdef && sdef.pack) {
    const a = sdef.anims.idle
    const h = (px * 0.9) / Math.max(1, SkinArt.aspect(sdef.pack, a.sheet))
    SkinArt.drawAnim(x, sdef.pack, a, now / 1000, px / 2, (px + h) / 2, h, 1)
    return
  }
  const fn = drawFn(id)
  const box = avatarBounds(id)
  if (!fn || !box) return
  const w = box.r - box.l
  const h = box.b - box.t
  const s = (px * 0.94) / Math.max(w, h)
  const k = reduceMotion() ? 0 : Math.sin(avatar.t * 2.2)
  // 以腳底中間為準一伸一縮，看起來像在呼吸
  x.translate(px / 2, px / 2 + (h * s) / 2)
  x.scale(1 - 0.012 * k, 1 + 0.028 * k)
  x.translate(-((box.l + box.r) / 2) * s, -box.b * s)
  fn(x, { scale: s, ...avatarOpts(id), blink: avatar.blinkT < 0.13 ? 1 : 0, time: now })
}

function avatarLoop(now) {
  requestAnimationFrame(avatarLoop)
  if (document.hidden || !S || now - avatar.last < 33) return // 大約 30 格就夠了
  drawAvatar(now)
}
requestAnimationFrame(avatarLoop)

// ---------------------------------------------------------------- 拿到東西的泡泡

const GOT_ICON = { material: '⛏️', treasure: '💎', gear: '🎁', exped: '🧭', achieve: '🏆' }
const gotQueue = []
let gotBusy = false

/** 挖到、掉了東西：左上角的吉祥物跳一下，旁邊冒一個「拿到什麼」的泡泡。一次來很多個就排隊一個一個冒。 */
function showGot(g) {
  if (!g || !g.text) return
  if (hold) {
    hold.gots.push(g) // 戰鬥還在播：打完再冒
    return
  }
  gotQueue.push(g)
  if (gotQueue.length > 8) gotQueue.splice(0, gotQueue.length - 8)
  if (!gotBusy) nextGot()
}

function nextGot() {
  const g = gotQueue.shift()
  if (!g) {
    gotBusy = false
    return
  }
  gotBusy = true
  stagePop(g)
  const pic = $('#hero-pic')
  pic.classList.remove('hop', 'r0', 'r1', 'r2', 'r3')
  void pic.offsetWidth // 重新播動畫
  pic.classList.add('hop', `r${g.what === 'material' ? 0 : g.rarity}`)
  const el = document.createElement('span')
  el.className = `got r${g.rarity} ${g.what}`
  el.textContent = `${GOT_ICON[g.what] || '✨'} ${g.text}`
  $('#got-layer').append(el)
  setTimeout(() => el.remove(), 2600)
  setTimeout(nextGot, 700)
}

// ---------------------------------------------------------------- 角色

// 能力值四項：key、名字、英文縮寫
const AP_ROWS = [
  ['str', '力量', 'STR'],
  ['dex', '敏捷', 'DEX'],
  ['int', '智力', 'INT'],
  ['luk', '幸運', 'LUK'],
]

const STAT_ORDER = [
  ['atk', '攻擊', (v) => Math.round(v)],
  ['def', '防禦', (v) => Math.round(v)],
  ['maxHp', '體力', (v) => Math.round(v)],
  ['spd', '速度', (v) => Math.round(v)],
  ['crit', '爆擊率', pct],
  ['critDmg', '爆擊傷害', pct],
  ['eva', '閃避', pct],
  ['dig', '挖掘速度', (v) => `+${pct(v)}`],
  ['luck', '幸運', (v) => `+${pct(v)}`],
  ['regen', '體力回復', (v) => `+${pct(v)}`],
]

function slotHTML(slot, it) {
  if (!it) {
    return `<button type="button" class="slot" data-action="slot" data-slot="${slot}">
      <span class="slot-empty"></span>
      <span class="slot-text"><span class="slot-label">${SLOT_NAME[slot]}</span><span class="slot-name muted">空著</span><span class="slot-stats">點一下去背包挑</span></span>
    </button>`
  }
  return `<button type="button" class="slot filled r${it.rarity}" data-action="item" data-id="${it.id}">
    ${img(gearIcon(it, 44), 44)}
    <span class="slot-text">
      <span class="slot-label">${SLOT_NAME[slot]}<span class="rtext">${rname(it.rarity)}</span></span>
      <span class="slot-name">${esc(itemName(it))}</span>
      <span class="slot-stats">${it.stats.map((s) => `<span>${esc(statText(s.stat, s.value))}</span>`).join('')}</span>
    </span>
  </button>`
}

/** 背包裡有沒有比現在穿的強的（給「一鍵換上最強」亮起來提醒）。 */
function betterGear() {
  const eq = me().equip
  const items = [...S.bag, ...S.pending]
  for (const kind of ['weapon', 'armor']) {
    const best = items.filter((x) => x.kind === kind && x.owner === S.active).reduce((a, b) => (!a || b.score > a.score ? b : a), null)
    if (best && (!eq[kind] || best.score > eq[kind].score)) return true
  }
  const worst = !eq.acc1 || !eq.acc2 ? 0 : Math.min(eq.acc1.score, eq.acc2.score)
  return items.some((x) => x.kind === 'acc' && x.score > worst)
}

function renderChar() {
  const id = S.active
  const m = me()
  const st = m.stats
  const reg = D.REGIONS[S.region]
  const tp = m.talentPoints
  const canRebirth = m.level >= D.LEVEL_CAP && m.rebirths < D.MAX_REBIRTH
  const notes = [
    st.travel ? '<span class="note good">✈️ 旅行者：兩個飾品來自不同地圖，攻防體速 +5%</span>' : '<span class="note">兩個飾品放不同地圖的，會多「旅行者」加成（攻防體速 +5%）</span>',
    S.resonance[S.region] ? `<span class="note good">🔗 ${esc(reg.name)}共鳴：${D.STATS[reg.resonance].name} +${S.resonance[S.region]}%</span>` : '',
    S.completed[S.region] ? `<span class="note good">📖 圖鑑集滿 ${S.completed[S.region]} 層：幸運 +${S.completed[S.region] * 2}%</span>` : '',
  ].filter(Boolean)

  const talents = reg.talents.map((t) => {
    const n = m.talents[t.id] || 0
    return `<div class="talent">
      <span><b>${t.name}</b> <span class="note">${D.STATS[t.stat].name} +${t.per}${D.STATS[t.stat].unit}／點</span></span>
      <span class="pips">${Array.from({ length: D.TALENT_MAX }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>
      <button type="button" class="btn round" data-action="talent" data-id="${t.id}" data-delta="-1" ${n ? '' : 'disabled'} aria-label="減少">−</button>
      <button type="button" class="btn round" data-action="talent" data-id="${t.id}" data-delta="1" ${tp.free > 0 && n < D.TALENT_MAX ? '' : 'disabled'} aria-label="增加">＋</button>
    </div>`
  }).join('')

  // 能力值（AP）：每加 1 點直接加上 S.apGain 那麼多的數值
  const ai = m.apInfo
  // 按了「＋」還沒確定的點數：換了角色、或剩下的點數變少（例如重新設定過）就清掉
  if (ui.apAddFor !== id) {
    ui.apAdd = {}
    ui.apAddFor = id
  }
  let pending = Object.values(ui.apAdd).reduce((a, b) => a + b, 0)
  if (pending > ai.free) {
    ui.apAdd = {}
    pending = 0
  }
  const room = ai.free - pending
  // 數值卡的預覽：有還沒確定的點數就請主程序算加完的數值（只算不存），算好再畫一次
  const pvKey = pending ? `${id}|${JSON.stringify(ui.apAdd)}|${stateAt}` : ''
  if (pending && (!ui.apPreview || ui.apPreview.key !== pvKey)) refreshApPreview(pvKey)
  const pv = pending && ui.apPreview && ui.apPreview.stats ? ui.apPreview.stats : null
  const apRows = AP_ROWS.map(([k, name, abbr]) => {
    const n = m.ap[k]
    const add = ui.apAdd[k] || 0
    // 每點加多少：小數照實際的寫（速度 +0.5），不要四捨五入；負的是代價（力量讓速度慢一點）
    const gain = Object.entries(S.apGain[k]).map(([stat, v]) => `${(D.STATS[stat] || { name: stat }).name} ${v < 0 ? '−' : '+'}${+Math.abs(v).toFixed(2)}${(D.STATS[stat] || {}).unit || ''}`).join('、')
    return `<div class="ap-row">
      <span class="ap-name"><b>${name}</b> <small>${abbr}</small><span class="ap-gain">每點 ${gain}</span></span>
      <b class="ap-num">${n}${add ? `<span class="ap-add">+${add}</span>` : ''}</b>
      <button type="button" class="btn round" data-action="pt" data-stat="${k}" data-delta="1" ${room > 0 ? '' : 'disabled'} aria-label="${name}加一點">＋</button>
      <button type="button" class="btn small ap-more" data-action="pt" data-stat="${k}" data-delta="5" ${room > 1 ? '' : 'disabled'} title="一次加 5 點（剩下不到 5 點就全部加進去）">＋5</button>
    </div>`
  }).join('')

  // 夥伴：點一下換上桌面（也就是冒險的主角）；探險中的會提早回來
  const friends = vMascots().map((fid) => {
    const f = S.mascots[fid]
    const where = D.REGIONS[D.MASCOTS[fid].region].name
    const tip = fid === id ? `${mname(fid)}正在桌面上（${where}）` : `點一下把${mname(fid)}換上桌面（${where}）${f.exped ? '，探險中的會提早回來' : ''}`
    return `<button type="button" class="mini ${fid === id ? 'on' : ''}" data-action="switch-mascot" data-id="${esc(fid)}" title="${esc(tip)}" ${fid === id ? 'aria-current="true"' : ''}>
      ${img(mascotThumb(fid, 38), 38)}
      <span>${esc(mname(fid))}</span>
      <span class="lvl">${fid === id ? '桌面上' : f.exped ? '🧭 探險中' : `Lv.${f.level}${f.rebirths ? ` ★${f.rebirths}` : ''}`}</span>
    </button>`
  }).join('')
  const resonance = vRegions().map((r) => `${esc(D.REGIONS[r].name)}共鳴 +${S.resonance[r]}%`).join('・') // 地圖名字可能是造型包寫的

  const better = betterGear()
  setHTML($('#panel-char'), `
    <section class="card">
      <div class="card-head">
        <h2><span class="h-icon" aria-hidden="true">🛡️</span>裝備</h2>
        <button type="button" class="btn small ${better ? 'primary' : ''}" data-action="autoEquip">${better ? '✨ ' : ''}一鍵換上最強</button>
      </div>
      <div class="slots">
        ${['weapon', 'armor', 'acc1', 'acc2'].map((s) => slotHTML(s, m.equip[s])).join('')}
      </div>
      <p class="note">專屬裝備只有${esc(mname(id))}能穿；通用飾品誰都能穿，每張地圖掉的加強方向不一樣。${better ? '<b class="good-text">背包裡有更強的裝備！</b>' : ''}</p>
    </section>
    <div class="cols">
      <section class="card">
        <div class="card-head">
          <h2><span class="h-icon" aria-hidden="true">🎯</span>能力值 <span class="note">${room ? `<b class="pt-free">還有 ${room} 點可以加</b>` : ai.free ? '點數都分好了，按確定加上去' : '點數都加好了'}</span></h2>
          <button type="button" class="btn small" data-action="pt-reset-open" title="花收藏點數重新設定能力值">重新設定</button>
        </div>
        <div class="ap-rows">${apRows}</div>
        ${pending ? `<div class="ap-confirm">
          <span>這次要加 <b>${pending}</b> 點，確定之後就不能減了</span>
          <button type="button" class="btn small" data-action="ap-cancel">取消</button>
          <button type="button" class="btn small primary" data-action="ap-ok">確定</button>
        </div>` : ''}
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">📊</span>數值 <span class="note">${esc(D.MASCOTS[id].trait)}</span></h2>
        <div class="stat-grid">
          ${STAT_ORDER.map(([k, n, f]) => statCell(k, n, f, st, pv)).join('')}
        </div>
        ${notes.join('')}
      </section>
    </div>
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🌟</span>轉生與天賦</h2>
      <div class="row">
        <span>轉生 <b>${m.rebirths}</b> / ${D.MAX_REBIRTH} 次${m.rebirths ? `・攻防體速 +${m.rebirths * S.rebirth.stat}%` : ''}${m.expBonus > 1 ? `・經驗 ×${m.expBonus.toFixed(2)}` : ''}</span>
        <button type="button" class="btn ${canRebirth ? 'primary' : ''} small" data-action="rebirth" ${canRebirth ? '' : 'disabled'}>轉生</button>
      </div>
      <p class="note">${m.level >= D.LEVEL_CAP ? (m.rebirths >= D.MAX_REBIRTH ? '已經轉滿 10 次了！' : `到等級上限了，可以轉生：回到 Lv.1，裝備和進度都保留，攻防體速 +${S.rebirth.stat}%、多 ${S.rebirth.talents} 點天賦。`) : `到 Lv.${D.LEVEL_CAP} 就可以轉生，每轉一次攻防體速 +${S.rebirth.stat}%、多 ${S.rebirth.talents} 點${esc(reg.name)}天賦。`}</p>
      <div class="row"><span class="note">天賦點數：剩 <b>${tp.free}</b>／共 ${tp.total}</span></div>
      <div class="talents">${talents}</div>
    </section>
    <section class="card">
      <div class="card-head">
        <h2><span class="h-icon" aria-hidden="true">👫</span>夥伴 <span class="note">點一下換上桌面・${resonance}</span></h2>
      </div>
      <div class="friends">${friends}</div>
    </section>`)
}

/** 數值卡的一格；pv 是按「＋」還沒確定時加完的數值，有變的話顯示加完的數字和差多少。 */
function statCell(k, name, f, st, pv) {
  const now = f(st[k])
  if (!pv) return `<div class="stat"><span>${name}</span><b>${now}</b></div>`
  const next = f(pv[k])
  if (next === now) return `<div class="stat"><span>${name}</span><b>${now}</b></div>`
  const d = pv[k] - st[k]
  const pctStat = !['atk', 'def', 'maxHp', 'spd'].includes(k)
  const diff = pctStat ? `${d < 0 ? '−' : '+'}${pct(Math.abs(d))}` : `${d < 0 ? '−' : '+'}${Math.abs(Math.round(pv[k]) - Math.round(st[k]))}`
  return `<div class="stat preview ${d < 0 ? 'down' : 'up'}"><span>${name}</span><b>${next}<small>${diff}</small></b></div>`
}

/** 請主程序算加點的預覽（不會真的加）；回來的時候還是同一組才用。 */
async function refreshApPreview(key) {
  ui.apPreview = { key, stats: null }
  const res = await api.act('previewAp', { ...ui.apAdd })
  if (!ui.apPreview || ui.apPreview.key !== key) return
  ui.apPreview.stats = res && res.ok ? res.stats : null
  if (tab === 'char') renderChar()
}

// ---------------------------------------------------------------- 冒險（地圖）

function levelRange(layer, cycle) {
  const [lo, hi] = D.layerLevels(S.region, layer)
  return `Lv.${lo + cycle * 35}～${hi + cycle * 35}`
}

function renderMap() {
  const m = me()
  const p = m.prog
  const reg = D.REGIONS[S.region]
  const map = D.MAPS[S.region]
  const layer = map[p.layer]
  const atFrontier = p.cycle === p.maxCycle && p.layer === p.maxLayer

  // 造型包的地圖有背景圖的話，每一層的按鈕上面放縮圖（同一張地圖的按鈕都放，沒有圖的留空，高度才一樣）
  const withBg = hasBackground(S.region)
  const cycles = Array.from({ length: p.maxCycle + 1 }, (_, c) => `<button type="button" data-action="cycle" data-cycle="${c}" class="${c === p.cycle ? 'on' : ''}">${esc(D.cycleName(c))}</button>`).join('')
  const layers = map.map((L, i) => {
    const locked = p.cycle === p.maxCycle && i > p.maxLayer
    const cleared = p.cycle < p.maxCycle || i < p.maxLayer
    return `<button type="button" class="layer ${i === p.layer ? 'on' : ''}" data-action="layer" data-layer="${i}" ${locked ? 'disabled' : ''}>
      ${withBg ? bgThumbHTML(S.region, i, 'layer-bg', 120, 35) : ''}<b>${locked ? '🔒 ' : cleared ? '✅ ' : ''}第 ${i + 1} 層</b>
      <span>${esc(L.name)}</span>
      <small>${levelRange(i, p.cycle)}</small>
    </button>`
  }).join('')

  let bossLine
  if (!atFrontier) bossLine = '<span class="note good">這一層的頭目已經打倒了，最遠那一層才會再出現頭目。</span>'
  else if (m.bossReady) bossLine = `<span class="note good">頭目出現了！${m.restT > 0 ? '休息好再來挑戰。' : ''}</span>`
  else bossLine = `<div class="progress"><span>頭目出現進度</span><span class="bar"><span data-w="${(p.wins / S.winsForBoss) * 100}"></span></span><span>${p.wins} / ${S.winsForBoss}</span></div>`

  const foes = [...layer.enemies.map((e) => ({ ...e, boss: false })), { ...layer.boss, boss: true }].map((e) => `
    <button type="button" class="foe ${e.boss ? 'boss' : ''}" data-action="foe" data-id="${e.id}">
      ${img(enemyIcon(e.id, 48), 48)}
      <span><b>${e.boss ? '👑 ' : ''}${esc(e.name)}</b><span class="foe-fact">${esc(e.fact)}</span></span>
    </button>`).join('')

  setHTML($('#panel-map'), `
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🗺️</span>${esc(reg.name)} <span class="note">${esc(reg.intro)}</span></h2>
      ${p.maxCycle > 0 ? `<div class="row"><span class="row-label">輪次</span><div class="seg">${cycles}</div></div>` : ''}
      <div class="layers" data-cols="${Math.min(5, map.length)}">${layers}</div>
    </section>
    <div class="cols">
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">👑</span>頭目：${esc(layer.boss.name)}</h2>
        ${bossLine}
        <div class="buttons">
          <button type="button" class="btn ${m.bossReady && m.restT <= 0 ? 'primary' : ''}" data-action="boss" ${m.bossReady && m.restT <= 0 && S.enabled ? '' : 'disabled'}>挑戰頭目</button>
        </div>
        <label class="check">
          <input type="checkbox" data-action="autoBoss" ${S.settings.autoBoss ? 'checked' : ''} />
          <span><strong>自動挑戰</strong><small>頭目出現、體力快滿的時候自己去打；輸了要等升級才再自動挑戰</small></span>
        </label>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">✨</span>桌面提示</h2>
        <div class="row">
          <span class="row-label">探險回來、掉裝備時</span>
          <div class="seg">
            <button type="button" data-action="fxMin" data-value="all" class="${S.settings.fxMin === 'all' ? 'on' : ''}">都冒</button>
            <button type="button" data-action="fxMin" data-value="rare" class="${S.settings.fxMin === 'rare' ? 'on' : ''}">稀有以上</button>
          </div>
        </div>
        <p class="note">升級時頭上冒星星、夥伴探險回來冒寶箱、掉裝備冒寶石；玩全螢幕遊戲、簡報的時候不會冒。打輸頭目時吉祥物會打個小盹（你在打字、玩遊戲就不睡）。</p>
      </section>
    </div>
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🔎</span>這一層會遇到</h2>
      <div class="foes">${foes}</div>
      <p class="note">敵人都是外來入侵種和汙染。點一下看小知識。</p>
    </section>`)
  renderStageText()
}

function renderStageText() {
  const m = me()
  const p = m.prog
  let wait
  if (!S.enabled) wait = '冒險模式關著'
  else if (m.restT > 0) wait = `💤 休息中，還要 ${mmss(left(m.restT))}`
  else if (S.nextEncounter !== null) wait = `⚔️ 下一隻敵人大約 ${mmss(left(S.nextEncounter))} 後出現`
  else wait = ''
  setHTML($('#stage-head'), `<b>${esc(D.MAPS[S.region][p.layer].name)}</b><span class="note">${wait}</span>`)
  const out = vMascots().filter((id) => S.mascots[id].exped).length
  setHTML($('#stage-foot'), `
    <span class="note">⚔️ 打贏 ${m.kills.toLocaleString()} 場・🧭 ${out ? `${out} 隻夥伴在探險` : '沒有夥伴在探險，挖寶要派夥伴去'}</span>
    <button type="button" class="btn small" data-action="replay" ${S.lastBattle ? '' : 'disabled'}>重播上一場</button>`)
}

// ---------------------------------------------------------------- 探險

/** 標頭的探險小標籤：幾隻在外面、最快的多久回來；沒人出去就提醒。 */
function expedChip() {
  const out = vMascots().map((id) => S.mascots[id].exped).filter(Boolean)
  if (!out.length) return '<button type="button" class="chip warn" data-action="tab-exped" title="挖寶要派閒著的夥伴去探險">🧭 沒有夥伴在探險</button>'
  const soon = Math.min(...out.map((e) => e.left))
  return `<button type="button" class="chip" data-action="tab-exped" title="點一下看探險">🧭 ${out.length} 隻在探險・最快 ${hms(left(soon))} 回來</button>`
}

/** 這隻的目的地選項：「最遠的那一層（跟著前線）」，再來是這張地圖有夥伴到過的每一層。 */
function destOptions(id, cur) {
  const region = D.MASCOTS[id].region
  const f = S.frontier[region]
  const map = D.MAPS[region]
  let html = `<option value="follow" ${cur === 'follow' ? 'selected' : ''}>最遠的那一層（跟著前線往下走）</option>`
  for (let c = f.cycle; c >= 0; c--) {
    html += `<optgroup label="${esc(D.cycleName(c))}">`
    for (let l = c === f.cycle ? f.layer : map.length - 1; l >= 0; l--) {
      const v = `${c}-${l}`
      html += `<option value="${v}" ${cur === v ? 'selected' : ''}>第 ${l + 1} 層「${esc(map[l].name)}」</option>`
    }
    html += '</optgroup>'
  }
  return html
}

/** 這隻在探險分頁上選的目的地和時間（沒選過就照上一趟）。 */
function expedChoice(id) {
  if (!ui.exped[id]) {
    const last = S.mascots[id].expedLast
    ui.exped[id] = { dest: last && !last.follow ? `${last.cycle}-${last.layer}` : 'follow', hours: last ? last.hours : 8 }
  }
  const c = ui.exped[id]
  // 選的那一層不能去了（例如讀到別的存檔）就改回跟著前線
  if (c.dest !== 'follow') {
    const [cy, ly] = c.dest.split('-').map(Number)
    const f = S.frontier[D.MASCOTS[id].region]
    if (cy > f.cycle || (cy === f.cycle && ly > f.layer)) c.dest = 'follow'
  }
  if (!S.expedHours.includes(c.hours)) c.hours = 8
  return c
}

function expedCard(id) {
  const m = S.mascots[id]
  const reg = D.REGIONS[D.MASCOTS[id].region]
  const head = `<div class="ex-head">
    ${img(mascotThumb(id, 40), 40)}
    <span class="ex-name"><b>${esc(mname(id))}</b> <span class="lvl">Lv.${m.level}${m.rebirths ? ` ★${m.rebirths}` : ''}</span><small>${esc(reg.name)}・挖掘速度 +${pct(m.stats.dig)}・幸運 +${pct(m.stats.luck)}</small></span>
  </div>`
  const last = m.expedLast ? `<p class="note ex-last" title="${esc(m.expedLast.text)}">上一趟：${esc(m.expedLast.text)}</p>` : ''

  if (id === S.active) {
    return `<section class="card ex-card front">${head}
      <p class="note good">⚔️ 正在桌面上冒險（前線只打怪，不挖寶）</p>
      <p class="note">換別隻上桌面之後，就可以派${esc(mname(id))}去探險。</p>${last}
    </section>`
  }
  if (m.exped) {
    const e = m.exped
    const L = D.MAPS[D.MASCOTS[id].region][e.layer]
    const rest = left(e.left)
    const done = ((e.total - rest) / e.total) * 100
    return `<section class="card ex-card out">${head}
      <p class="ex-where">🧭 ${esc(D.cycleName(e.cycle))}・第 ${e.layer + 1} 層「${esc(L.name)}」${e.follow ? '<span class="note">（跟著前線）</span>' : ''}</p>
      <div class="progress"><span>${e.hours} 小時</span><span class="bar"><span data-w="${done.toFixed(1)}"></span></span><span>還要 ${hms(rest)}</span></div>
      <div class="buttons"><button type="button" class="btn small" data-action="exped-recall" data-mascot="${id}" ${S.enabled ? '' : 'disabled'}>叫回來</button>
      <span class="note">提早叫回來照走了多久算，沒有長時間的加成</span></div>${last}
    </section>`
  }
  const c = expedChoice(id)
  const est = m.expedEst[c.hours]
  const hours = S.expedHours.map((h) => `<button type="button" data-action="exped-hours" data-mascot="${id}" data-hours="${h}" class="${c.hours === h ? 'on' : ''}">${h} 小時</button>`).join('')
  return `<section class="card ex-card home">${head}
    <div class="ex-form">
      <select class="small" data-action="exped-dest" data-mascot="${id}" aria-label="去哪裡">${destOptions(id, c.dest)}</select>
      <div class="seg">${hours}</div>
    </div>
    <p class="note">大約${esc(reg.verb.slice(0, 1))} <b>${Math.round(est.digs)}</b> 次、經驗 +${Math.round(est.exp).toLocaleString()}${c.hours > 1 ? `（${c.hours} 小時多 ${c.hours === 8 ? '20' : '10'}%）` : ''}</p>
    <div class="buttons"><button type="button" class="btn small primary" data-action="exped-go" data-mascot="${id}" ${S.enabled ? '' : 'disabled'}>出發</button>
    <span class="note">🏠 在家休息</span></div>${last}
  </section>`
}

/** 這張地圖有沒有用到背景圖（地圖預設或任何一層）。 */
function hasBackground(region) {
  return D.MAPS[region].some((_, i) => D.layerBackground(region, i))
}

/** 背景圖的縮圖 <img>；這層沒有圖的照地圖的顏色畫漸層（跟戰鬥畫面一樣），還在載入的放空格子。 */
function bgThumbHTML(region, layer, cls, w, h) {
  const url = bgThumb(region, layer, w, h)
  if (url) return `<img class="${cls}" src="${url}" alt="" draggable="false" />`
  return `<span class="${cls} none" ${url === null ? `data-bg="${bgColors(region).join(',')}"` : ''}></span>`
}

/** 一張地圖的探路進度：在最遠那一層挖滿幾次可以探到下一層；這一輪探到底了就要靠前線打頭目進下一輪。 */
function exploreLine(region, withBg) {
  const x = S.explore[region]
  const reg = D.REGIONS[region]
  const L = D.MAPS[region][x.layer]
  const where = `${esc(D.cycleName(x.cycle))}・第 ${x.layer + 1} 層「${esc(L.name)}」`
  const rest = x.need === null
    ? '<span class="note ex-full">這一輪探到底了，要進下一輪得靠前線打頭目</span>'
    : `<span class="bar" title="在這一層再挖 ${(x.need - x.digs).toLocaleString()} 次就能探到第 ${x.layer + 2} 層"><span data-w="${((x.digs / x.need) * 100).toFixed(1)}"></span></span><span class="bar-num">${x.digs.toLocaleString()} / ${x.need.toLocaleString()} 次</span>`
  return `${withBg ? bgThumbHTML(region, x.layer, 'ex-bg', 62, 18) : ''}<b>${esc(reg.name)}</b><span class="ex-where-s">${where}</span>${rest}`
}

/**
 * 探險分頁。倒數每秒都會變，所以上面的說明和每張卡片各自更新，
 * 不整頁重畫；目的地的下拉選單開著（有焦點）時那張卡片先不動，不然選單會被收起來。
 */
function renderExped() {
  const panel = $('#panel-exped')
  // 看得到的夥伴變了（設定裡關掉、打開角色）就整個重建
  const ids = vMascots().join(',')
  if (!panel.querySelector('.ex-grid') || panel.dataset.ids !== ids) {
    panel.dataset.ids = ids
    panel._html = null
    panel.innerHTML = `<div class="ex-top"></div><div class="ex-grid">${vMascots().map((id) => `<div class="ex-slot" data-ex="${id}"></div>`).join('')}</div>`
  }
  const idle = vMascots().filter((id) => id !== S.active && !S.mascots[id].exped).length
  // 有一張地圖用到背景圖，探路進度每一列前面就放那一層的縮圖
  const withBg = vRegions().some(hasBackground)
  setHTML(panel.querySelector('.ex-top'), `
    <section class="card">
      <div class="card-head">
        <h2><span class="h-icon" aria-hidden="true">🧭</span>探險 <span class="note">閒著的夥伴去挖材料和收藏品</span></h2>
        <button type="button" class="btn small ${idle ? 'primary' : ''}" data-action="exped-all" ${idle && S.enabled ? '' : 'disabled'}>閒著的全部出發${idle ? `（${idle} 隻）` : ''}</button>
      </div>
      <p class="note">挖寶只在探險裡：桌面上那隻在前線打怪，其他夥伴可以派去這張地圖有夥伴到過的任何一層。時間到帶回強化材料、收藏品和一點經驗（前線的 1/4）；挖掘速度越高挖越多，幸運越高越容易挖到收藏品。只算程式開著的時間。</p>
      <h3 class="ex-sub">🗺️ 探路進度 <span class="note">在最遠那一層探險挖滿次數，這張地圖的夥伴就能再往下一層（只能探到這一輪的最後一層）</span></h3>
      <div class="ex-explore ${withBg ? 'with-bg' : ''}">${vRegions().map((r) => exploreLine(r, withBg)).join('')}</div>
      <label class="check">
        <input type="checkbox" data-action="autoExped" ${S.settings.autoExped ? 'checked' : ''} />
        <span><strong>回來後自動再出發</strong><small>同樣的時間；選「跟著前線」的會去現在最遠的那一層</small></span>
      </label>
    </section>`)
  for (const id of vMascots()) {
    const slot = panel.querySelector(`[data-ex="${id}"]`)
    if (slot.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') continue
    setHTML(slot, expedCard(id))
  }
}

// ---------------------------------------------------------------- 戰鬥畫面

/**
 * 冒險分頁上面那一格，有三種狀態：
 *   閒逛：沒在打的時候，吉祥物在場景裡自由活動，動作跟桌面上一樣（用同一套畫法和參數：
 *         走路的步伐、拍翅膀、飛的時候往前傾收腳、降落後走路啄地、游泳擺尾），拿到東西時跳一下冒圖示
 *   遇敵：敵人從畫面外走進來 → 吉祥物頭上冒「！」→ 兩邊衝過去撞在一起 → 閃白光、黑條收起來（很早期寶可夢那種）
 *   戰鬥：吉祥物在左、敵人在右，攻擊時往前衝一下再退回來，被打到閃一下、跳出傷害數字，上面兩條血條
 * 打完淡回閒逛。戰鬥本身是主程序一次算完的，這裡只是照紀錄播。
 */
const stage = $('#stage')
const sc = stage.getContext('2d')
const W = 720
const H = 210
const GROUND = 176 // 腳踩在這條線上
let play = null    // 正在播的戰鬥：{ b, i, t, hpA, hpB, fx: [], end, lunge, wait, intro }
let enc = null     // 正在播的遇敵：{ b, t, side, x0, y, stopX, boss }
let fadeIn = 0     // 打完回到閒逛時的白光淡出

// ---------------------------------------------------------------- 先不要爆雷

/**
 * 主程序一瞬間就把整場算完，新狀態（體力、經驗、休息中、掉了什麼）馬上送過來。
 * 播新的一場時先壓著：畫面停在打之前的樣子，泡泡排著，最後一擊打完才一次顯示。
 * { b: 正在播的那場, latest: 壓著的最新狀態, at: 收到的時間, gots: 排著的泡泡, until: 最晚放出來的時間 }
 */
let hold = null
const REVEAL_AFTER = 0.6 // 最後一擊之後多久放出來（秒）：敵人倒下、吉祥物變淡的時候

/** 播新的一場（不是重播）：從這裡開始壓著結果。 */
function playNew(b) {
  if (!b || !D.ENEMIES[b.enemy.id]) return
  if (!hold) hold = { latest: null, at: 0, gots: [] }
  hold.b = b // 上一場還沒放出來就接著播下一場（頭目戰）：一起壓到這一場播完
  hold.until = performance.now() + (ENC.close + 0.9 + b.turns.length * TURN + 3) * 1000
  startEncounter(b)
}

/** 把壓著的狀態和泡泡放出來。 */
function reveal() {
  const h = hold
  if (!h) return
  hold = null
  if (h.latest) apply(h.latest, h.at)
  for (const g of h.gots) showGot(g)
}

/** 每一格檢查：播的不是壓著的那場了（例如換角色）或等太久，就直接放出來。切分頁、縮小視窗不算，戰鬥會在背後繼續打完。 */
function checkHold() {
  if (!hold) return
  const cur = enc ? enc.b : play ? play.b : null
  if (cur !== hold.b || performance.now() > hold.until) reveal()
}

const BG = {
  sky: ['#bfe6ff', '#eaf6ff', '#a8d890'],
  land: ['#f6e2b8', '#fff3dc', '#b89a6a'],
  water: ['#8fd0ec', '#d8f2fb', '#5aa0c8'],
}
/** 地圖的顏色：造型包有給就用造型包的，不然照它借的天空／大地／水域。 */
const bgColors = (r) => (D.REGIONS[r] && D.REGIONS[r].colors) || BG[(D.REGIONS[r] && D.REGIONS[r].base) || r] || BG.land
/** 背景的景色（雲、山、水草）照哪一種畫。 */
const sceneOf = (r) => (D.REGIONS[r] && D.REGIONS[r].base) || r

/**
 * 造型包的背景圖（rpg-data.js 的 layerBackground：這層自己的，沒有就地圖預設的）。
 * 圖第一次用到才跟主程序要，載入好叫 skinReady 重畫分頁（縮圖）；還沒好之前照顏色畫。
 */
const bgImgs = new Map() // 'pack|file' → { img, ready }
function bgImage(region, layer) {
  const bg = D.layerBackground(region, layer)
  if (!bg || !api.skinBackground) return null
  const key = `${bg.pack}|${bg.file}`
  let s = bgImgs.get(key)
  if (!s) {
    s = { img: new Image(), ready: false }
    bgImgs.set(key, s)
    api.skinBackground(bg.pack, bg.file).then((url) => {
      if (!url) return
      s.img.onload = () => {
        s.ready = true
        skinReady()
      }
      s.img.src = url
    }).catch(() => { /* 讀不到就一直用顏色畫 */ })
  }
  return s.ready ? { img: s.img, bg } : null
}

/**
 * 圖上要畫到 w × h 的那一塊：crop（沒有就整張）照比例填滿，多的左右切一樣多、上下只切上面
 * （地面在下面，不能切掉）。編輯器框好的 crop 剛好是戰鬥畫面的比例，就是原封不動。
 */
function bgSource(b, w = W, h = H) {
  let [sx, sy, sw, sh] = b.bg.crop || [0, 0, b.img.naturalWidth, b.img.naturalHeight]
  const k = w / h
  if (sw / sh > k) {
    const nw = sh * k
    sx += (sw - nw) / 2
    sw = nw
  } else {
    const nh = sw / k
    sy += sh - nh
    sh = nh
  }
  return [sx, sy, sw, sh]
}

/** 這一層背景圖的縮圖（data URL）；沒有背景圖回傳 null，圖還在載入回傳 ''。 */
const bgThumbs = new Map()
function bgThumb(region, layer, w, h) {
  const b = bgImage(region, layer)
  if (!b) return D.layerBackground(region, layer) ? '' : null
  const key = `${b.bg.pack}|${b.bg.file}|${b.bg.crop || ''}|${w}x${h}`
  if (!bgThumbs.has(key)) {
    const k = dpr()
    const cv = document.createElement('canvas')
    cv.width = Math.round(w * k)
    cv.height = Math.round(h * k)
    const c = cv.getContext('2d')
    c.imageSmoothingQuality = 'high'
    c.drawImage(b.img, ...bgSource(b, w, h), 0, 0, cv.width, cv.height)
    bgThumbs.set(key, cv.toDataURL())
  }
  return bgThumbs.get(key)
}
const RARITY_COLOR = ['#b9bdc6', '#4d9cf5', '#a96cf5', '#f0b21f']

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, k) => a + (b - a) * k
const rand = (a, b) => a + Math.random() * (b - a)
const easeOut = (k) => 1 - (1 - k) * (1 - k)
const easeIn = (k) => k * k
const TAU = Math.PI * 2

/** 往 target 靠近，每次最多 rate（跟 app.js 的 approach 一樣）。 */
function approach(v, target, rate) {
  return v < target ? Math.min(target, v + rate) : Math.max(target, v - rate)
}

// ---------------------------------------------------------------- 吉祥物（跟桌面上同一套畫法）

/**
 * 每隻動物在冒險畫面裡怎麼動，對應 app.js 的 engine：
 *   crawl 走路（螃蟹、黑熊、穿山甲）：stride 是走幾 px 算一步，跟 app.js 一樣
 *   fly   飛（小鳥、黑面琵鷺）：在空中飛來飛去，偶爾降落在地上走走、啄地，再飛起來
 *   swim  游（綠蠵龜、櫻花鉤吻鮭、台灣白海豚）：在水裡游來游去，身後一串泡泡
 * top 是頭頂離腳底多高（scale = 1 時，同 app.js），scale 是在這個畫面裡放多大。
 */
const PUPPET = {
  crab: { kind: 'crawl', speed: 42, stride: 26, top: 68, scale: 1.1 },
  bear: { kind: 'crawl', speed: 32, stride: 70, top: 84, scale: 1, sleep: 'sit' },
  pangolin: { kind: 'crawl', speed: 28, stride: 30, top: 40, scale: 1.25, sleep: 'curl' },
  bird: { kind: 'fly', top: 74, scale: 1.1 },
  spoonbill: { kind: 'fly', top: 86, scale: 1 },
  turtle: { kind: 'swim', speed: 50, top: 32, scale: 1.4 },
  salmon: { kind: 'swim', speed: 62, top: 32, scale: 1.4 },
  dolphin: { kind: 'swim', speed: 68, top: 44, scale: 1.15 },
}

const puppetDef = () => {
  const def = D.MASCOTS[S.active]
  if (def && def.pack) return packPuppet(def)
  return PUPPET[S.active] || PUPPET.crab
}

// 造型包的角色：移動方式照 pack.json 的 move（walk 用走路的、fly 飛、swim 游），大小是 size
const packPuppets = new Map()
function packPuppet(def) {
  if (!packPuppets.has(def)) {
    packPuppets.set(def, { kind: def.move === 'fly' ? 'fly' : def.move === 'swim' ? 'swim' : 'crawl', speed: 40, stride: 30, top: def.size, scale: 1, pack: def.pack })
  }
  return packPuppets.get(def)
}

/**
 * 畫造型包的角色：照現在在做什麼挑動作（戰鬥中攻擊、被打，休息睡覺，飛、游、走、跑、站著），
 * 沒有的動作用最接近的代替。x 是中心、y 是腳底，k 是再放大幾倍。
 */
function drawSkinPuppet(def, x, y, k, o) {
  const r = roam
  const a = def.anims
  const kind = puppetDef().kind
  let anim = a.idle
  let t = performance.now() / 1000
  let once = false
  const hitBy = play && play.i >= 0 ? play.b.turns[play.i] : null
  const seed = play ? play.b.t / 1000 + play.i * 31 : 0 // 每一下挑一次版本
  if (play && play.lunge === 'a' && play.t < TURN * 0.6 && a.attack) {
    anim = a.attack
    t = play.t
    once = true
  } else if (hitBy && hitBy.who === 'b' && !hitBy.miss && play.t < 0.45 && a.hit) {
    anim = a.hit
    t = play.t
    once = true
  } else if (o.resting) anim = a.sleep || a.idle
  else if (kind === 'fly' && r.mode === 'air') anim = a.fly || a.walk
  else if (kind === 'swim') anim = a.swim || a.walk
  else if (r.speed > 120 && a.run) anim = a.run
  else if (r.speed > 3) anim = a.walk
  const h = def.size * k
  const dir = o.dir !== undefined ? o.dir : r.dir
  if (o.shadow !== false && kind !== 'swim') {
    sc.save()
    sc.fillStyle = 'rgba(40, 30, 20, 0.16)'
    sc.beginPath()
    sc.ellipse(x, y, h * 0.32, h * 0.07, 0, 0, TAU)
    sc.fill()
    sc.restore()
  }
  SkinArt.drawAnim(sc, def.pack, anim, t, x, y, h, dir, once, seed)
}

// 閒逛（和接在後面的遇敵）時再縮小一點，場景看起來比較寬；戰鬥畫面另外放大（drawBattle 的 1.2）
const ROAM_K = 0.7

function drawFn(id) {
  if (id === 'crab') return (c, o) => window.CrabArt.drawCrab(c, { ...o, hue: 186 }) // 不忙的時候的青色
  if (id === 'bird') return window.BirdArt.drawBird
  return window.MascotArt && window.MascotArt[id] && window.MascotArt[id].draw
}

/** 吉祥物現在的樣子（位置和動作參數），閒逛、遇敵、戰鬥共用。 */
const roam = {
  x: 160,
  y: GROUND,
  dir: 1,
  vx: 0,
  vy: 0,
  speed: 0,
  phase: 0,
  look: 0,
  // 飛的
  mode: 'ground',  // 'air' 在空中 | 'ground' 在地上
  flap: 0,
  spread: 0,
  tilt: 0,
  peck: 0,
  squash: 0,
  legs: 'stand',
  act: 'stand',    // 在地上做什麼：'stand' | 'walk' | 'peck'
  actT: 0,
  // 共用
  target: null,    // 要去哪：走路的是 x，飛、游的是 { x, y }
  wait: 1.2,       // 停下來發呆還要幾秒
  blink: 0,
  blinkT: 3,
  hop: 0,          // 挖到東西時跳一下
  pops: [],        // 頭上冒出來的圖示：{ icon, rarity, t }
  bubbles: [],     // 游泳時身後的泡泡：{ x, y, r, life }
  bubbleT: 0,
}

function pickX() {
  let to = rand(70, W - 70)
  if (Math.abs(to - roam.x) < 120) to = roam.x < W / 2 ? to + 200 : to - 200
  return clamp(to, 60, W - 60)
}

function stepBlink(dt, resting) {
  roam.blinkT -= dt
  if (roam.blinkT < 0) roam.blinkT = rand(2.5, 5)
  roam.blink = resting ? 1 : roam.blinkT < 0.13 ? 1 : 0
}

function stepRoam(dt, resting) {
  const def = puppetDef()
  roam.hop = Math.max(0, roam.hop - dt)
  for (const p of roam.pops) p.t += dt
  roam.pops = roam.pops.filter((p) => p.t < 1.6)
  stepBlink(dt, resting)
  stepBubbles(dt)
  if (def.kind === 'crawl') roamCrawl(dt, def, resting)
  else if (def.kind === 'fly') roamFly(dt, def, resting)
  else roamSwim(dt, def, resting)
}

/** 走路：走到一個點、停下來發呆、再走。 */
function roamCrawl(dt, def, resting) {
  const r = roam
  r.y = GROUND
  let want = 0
  if (resting) {
    r.target = null
  } else if (r.wait > 0) {
    r.wait -= dt
  } else if (r.target === null) {
    r.target = pickX()
  } else {
    const d = r.target - r.x
    r.dir = d >= 0 ? 1 : -1
    want = def.speed
    if (Math.abs(d) < 3) {
      r.target = null
      r.wait = rand(0.8, 3.4)
      want = 0
      r.speed = 0
    }
  }
  r.speed = approach(r.speed, want, dt * 160)
  const step = r.speed * dt
  r.x = clamp(r.x + r.dir * step, 50, W - 50)
  r.phase += (step / def.stride) * TAU + dt * 1.1
  r.look = approach(r.look, r.speed > 3 ? r.dir : 0, dt * 5)
}

const airTarget = () => ({ x: rand(70, W - 70), y: rand(86, 150) })

/** 飛：在空中飛到一個點，有時候降落到地上走走、啄地，過一下再飛起來。 */
function roamFly(dt, def, resting) {
  const r = roam
  if (r.mode === 'air') {
    if (resting && (!r.target || r.target.y < GROUND)) r.target = { x: r.x, y: GROUND } // 要睡覺了：先降落
    if (!r.target) r.target = airTarget()
    const dx = r.target.x - r.x
    const dy = r.target.y - r.y
    const dist = Math.hypot(dx, dy)
    const maxV = 130
    const sp = Math.min(maxV, dist * 2.2 + 20)
    const dvx = dist > 1 ? (dx / dist) * sp : 0
    const dvy = dist > 1 ? (dy / dist) * sp : 0
    r.vx += (dvx - r.vx) * Math.min(1, dt * 2.5)
    r.vy += (dvy - r.vy) * Math.min(1, dt * 2.5)
    r.x = clamp(r.x + r.vx * dt, 50, W - 50)
    r.y = Math.min(GROUND, r.y + r.vy * dt)
    r.speed = Math.hypot(r.vx, r.vy)
    if (Math.abs(r.vx) > 15) r.dir = r.vx > 0 ? 1 : -1
    // 往下滑翔時拍得慢，爬升時拍得快（同 app.js）
    const gliding = r.vy > 40 && dist > 60
    r.flap += dt * TAU * (3.2 + (r.vy < -30 ? 1.5 : 0)) * (gliding ? 0.35 : 1)
    r.spread = approach(r.spread, 1, dt * 8)
    r.tilt = approach(r.tilt, clamp(r.vx / maxV, -1, 1) * 0.5, dt * 6)
    r.look = approach(r.look, r.dir * 0.8, dt * 6)
    r.peck = approach(r.peck, 0, dt * 8)
    r.legs = 'tuck'
    if (dist < 6) {
      if (r.target.y >= GROUND) {
        // 降落：壓扁一下，在地上待一陣子
        r.mode = 'ground'
        r.y = GROUND
        r.vx = 0
        r.vy = 0
        r.squash = 1
        r.wait = rand(3, 7)
        r.act = 'stand'
        r.actT = rand(0.6, 1.4)
        r.target = null
      } else {
        r.target = Math.random() < 0.4 ? { x: clamp(r.x + rand(-220, 220), 60, W - 60), y: GROUND } : airTarget()
      }
    }
    return
  }
  // 在地上：站著、走幾步、低頭啄一啄
  r.y = GROUND
  r.speed = 0
  r.spread = approach(r.spread, 0, dt * 4)
  r.tilt = approach(r.tilt, 0, dt * 6)
  r.squash = approach(r.squash, 0, dt * 4)
  if (resting) {
    r.legs = 'stand'
    r.peck = approach(r.peck, 0, dt * 8)
    r.look = approach(r.look, 0, dt * 4)
    return
  }
  r.wait -= dt
  r.actT -= dt
  if (r.actT <= 0) {
    const k = Math.random()
    r.act = k < 0.4 ? 'walk' : k < 0.7 ? 'peck' : 'stand'
    r.actT = rand(0.8, 2.2)
    if (r.act === 'walk') r.dir = r.x < 120 ? 1 : r.x > W - 120 ? -1 : Math.random() < 0.5 ? 1 : -1
  }
  if (r.act === 'walk') {
    const sp = 30
    r.x = clamp(r.x + r.dir * sp * dt, 50, W - 50)
    r.phase += ((sp * dt) / 26) * TAU
    r.speed = sp
    r.legs = 'walk'
    r.look = approach(r.look, r.dir, dt * 5)
  } else {
    r.legs = 'stand'
    r.look = approach(r.look, 0, dt * 3)
  }
  r.peck = approach(r.peck, r.act === 'peck' && Math.sin(r.actT * 11) > 0 ? 1 : 0, dt * 8)
  if (r.wait <= 0) {
    // 飛起來
    r.mode = 'air'
    r.target = airTarget()
    r.vy = -90
  }
}

/** 游：在水裡游到一個點再換下一個，休息的時候沉到底下慢慢擺。 */
function roamSwim(dt, def, resting) {
  const r = roam
  if (resting) r.target = { x: r.x, y: 182 }
  else if (!r.target || r.target.y >= 182) r.target = { x: pickX(), y: rand(100, 172) }
  const maxV = resting ? 15 : def.speed
  const dx = r.target.x - r.x
  const dy = r.target.y - r.y
  const dist = Math.hypot(dx, dy)
  const sp = Math.min(maxV, dist * 1.5 + 8)
  const dvx = dist > 1 ? (dx / dist) * sp : 0
  const dvy = dist > 1 ? (dy / dist) * sp : 0
  r.vx += (dvx - r.vx) * Math.min(1, dt * 1.6)
  r.vy += (dvy - r.vy) * Math.min(1, dt * 1.6)
  r.x = clamp(r.x + r.vx * dt, 60, W - 60)
  r.y = clamp(r.y + r.vy * dt, 70, 184)
  r.speed = Math.hypot(r.vx, r.vy)
  if (Math.abs(r.vx) > 8) r.dir = r.vx > 0 ? 1 : -1
  // 畫法是先左右翻再轉，正的角度不管朝哪邊都是頭朝下（同 app.js）
  r.tilt = approach(r.tilt, clamp(r.vy / Math.max(1, maxV), -1, 1) * 0.5, dt * 3)
  r.phase += dt * (resting ? 1 : 2.2 + 2 * (r.speed / maxV))
  if (dist < 8 && !resting) r.target = null
  if (!resting && r.speed > 10) {
    r.bubbleT -= dt
    if (r.bubbleT <= 0) {
      r.bubbleT = rand(0.15, 0.35)
      r.bubbles.push({ x: r.x - r.dir * 26 * def.scale * ROAM_K, y: r.y - rand(4, 14), r: rand(1.6, 3.4), life: 1 })
    }
  }
}

function stepBubbles(dt) {
  for (const b of roam.bubbles) {
    b.y -= 28 * dt
    b.x += Math.sin(b.y * 0.08) * 0.3
    b.life -= dt * 0.6
  }
  roam.bubbles = roam.bubbles.filter((b) => b.life > 0)
}

/** 遇敵、戰鬥的時候在原地動：拍翅膀、擺尾、走路（moving 是往前衝的速度）。 */
function animInPlace(dt, moving) {
  const def = puppetDef()
  const r = roam
  stepBlink(dt, false)
  stepBubbles(dt)
  if (def.kind === 'crawl') {
    r.speed = moving
    r.phase += ((moving * dt) / def.stride) * TAU + dt * 1.1
  } else if (def.kind === 'fly') {
    if (r.mode === 'air') {
      r.flap += dt * TAU * 3.6
      r.spread = approach(r.spread, 1, dt * 8)
      r.legs = 'tuck'
    } else {
      // 站在地上：往前衝的時候張開翅膀跳過去
      r.legs = moving ? 'walk' : 'stand'
      r.phase += ((moving * dt) / 26) * TAU
      r.flap += dt * TAU * 7
      r.spread = approach(r.spread, moving ? 0.7 : 0, dt * 8)
      r.peck = approach(r.peck, 0, dt * 8)
    }
    r.speed = moving
    r.tilt = approach(r.tilt, 0, dt * 6)
  } else {
    r.speed = moving
    r.phase += dt * (2.6 + moving / 40)
    r.tilt = approach(r.tilt, 0, dt * 3)
  }
}

/** 照現在的動作參數畫吉祥物。x 是中心、y 是腳底（游泳的是肚子底），k 是再放大幾倍。 */
function drawPuppet(x, y, k = 1, o = {}) {
  const sdef = D.MASCOTS[S.active]
  if (sdef && sdef.pack) return drawSkinPuppet(sdef, x, y, k, o)
  const fn = drawFn(S.active)
  if (!fn) return
  const def = puppetDef()
  const r = roam
  const resting = !!o.resting
  const opts = {
    scale: def.scale * k,
    phase: r.phase,
    speed: r.speed,
    dir: o.dir !== undefined ? o.dir : r.dir,
    look: o.look !== undefined ? o.look : r.look,
    blink: r.blink,
    heat: 0,
    time: performance.now(),
    detail: 'high',
    shadow: o.shadow !== undefined ? o.shadow : true,
  }
  if (def.kind === 'crawl') {
    opts.pose = resting && def.sleep ? def.sleep : 'walk'
    if (S.active === 'crab' && resting) opts.bash = [0.95, 0.95] // 睡覺時兩隻螯垂在地上（同 app.js）
  } else if (def.kind === 'fly') {
    Object.assign(opts, {
      flap: r.flap, spread: r.spread, tilt: r.tilt, legs: r.legs, peck: r.peck,
      squash: r.squash, fluff: resting ? 1 : 0, bob: 0, bobAmp: 0,
    })
  } else {
    Object.assign(opts, { pose: 'swim', tilt: r.tilt })
  }
  sc.save()
  sc.translate(x, y)
  fn(sc, opts)
  sc.restore()
}

/** 挖到、拿到東西：停下來跳一下，頭上冒個圖示。 */
function stagePop(g) {
  if (tab !== 'map' || play || enc) return
  if (puppetDef().kind === 'crawl') {
    roam.target = null
    roam.wait = Math.max(roam.wait, 1.4)
    roam.speed = 0
  }
  roam.hop = 0.5
  roam.pops.push({ icon: GOT_ICON[g.what] || '✨', rarity: g.what === 'material' ? 0 : g.rarity, t: 0 })
}

// ---------------------------------------------------------------- 遇敵

/** 新的一場：先播遇敵，再進戰鬥畫面。 */
function startEncounter(b) {
  if (!b || !D.ENEMIES[b.enemy.id]) return
  battleAt = performance.now() // 從現在開始算，不要把閒著的時間算進去
  // 敵人從離吉祥物比較遠的那一邊走進來
  const side = roam.x < W / 2 ? 1 : -1
  const def = puppetDef()
  if (def.kind === 'crawl') roam.y = GROUND
  enc = {
    b,
    t: 0,
    side,
    x0: roam.x,
    y: roam.y,
    stopX: roam.x + side * 170,
    boss: b.enemy.boss,
  }
  play = null
  roam.target = null
  roam.vx = 0
  roam.vy = 0
  roam.dir = side
  roam.look = side
}

const ENC = { walk: 1.0, notice: 0.25, rush: 1.0, bump: 1.35, flash: 1.65, close: 2.15 }

function stepEncounter(dt) {
  if (!enc) return
  enc.t += dt
  const rushing = enc.t >= ENC.rush && enc.t < ENC.bump
  animInPlace(dt, rushing ? 180 : 0)
  if (enc.t >= ENC.close) {
    const b = enc.b
    enc = null
    startBattle(b, true)
  }
}

/** 黑條：很早期寶可夢進戰鬥時那種，一條一條從左右兩邊交錯蓋過來。k = 0 沒有、1 全黑。 */
function drawStripes(k) {
  if (k <= 0) return
  const n = 10
  const h = H / n
  sc.save()
  sc.fillStyle = '#1b1726'
  for (let i = 0; i < n; i++) {
    const w = W * clamp(k * 1.25 - (i % 2) * 0.12, 0, 1)
    if (i % 2) sc.fillRect(W - w, i * h, w, h + 1)
    else sc.fillRect(0, i * h, w, h + 1)
  }
  sc.restore()
}

// ---------------------------------------------------------------- 敵人的動作

/**
 * 敵人怎麼動，照圖的畫法分：
 *   float 飄在空中上下浮（塑膠袋、雲、氣球、魚、海裡的垃圾）
 *   sway  固定在地上左右搖（網子、樹、藤蔓、塔、水壩）
 *   buzz  機器一直抖（鏈鋸、抽水馬達）
 *   hop   動物一跳一跳（鳥、蛙）
 *   其他  呼吸一樣一伸一縮
 */
const FOE_MOTION = {}
for (const s of ['windbag', 'balloon', 'cloud', 'typhoon', 'ghgcloud', 'heat', 'particles', 'jellybag', 'bag', 'noise', 'murkydrop', 'drop', 'thermo', 'fish', 'garbage', 'bottle', 'straw']) FOE_MOTION[s] = 'float'
for (const s of ['mistnet', 'vine', 'tree', 'tower', 'glass', 'net', 'gillnet', 'trawl', 'dam', 'pipeout']) FOE_MOTION[s] = 'sway'
for (const s of ['saw', 'pump']) FOE_MOTION[s] = 'buzz'
for (const s of ['bird', 'frog', 'kaloula']) FOE_MOTION[s] = 'hop'

/** 敵人眨眼的計時（同一時間只會有一隻敵人在畫面上）。 */
const foe = { blinkT: 2.5, blink: false }
function stepFoe(dt) {
  foe.blinkT -= dt
  if (foe.blinkT < 0) foe.blinkT = rand(2, 4.5)
  foe.blink = foe.blinkT < 0.14
}

/**
 * 畫一隻敵人：cx 是中心、by 是腳底，size 是圖的大小，flip 翻過來（敵人的圖都朝右）。
 * a.knock 0～1：被打到往後退、往後仰；a.fall 0～1：被打倒往後倒；back 是「往後」是哪一邊（+1 右、-1 左）。
 */
function drawFoe(art, cx, by, size, flip, a = {}) {
  if (art.pack) return drawSkinFoe(art, cx, by, size, flip, a)
  const t = performance.now() / 1000
  const back = a.back || 1
  const still = reduceMotion()
  sc.save()
  sc.translate(cx, by)
  if (a.knock) {
    sc.translate(back * 18 * a.knock, 0)
    sc.rotate(back * 0.2 * a.knock)
  }
  if (a.fall) {
    sc.rotate(back * 0.9 * a.fall)
    sc.translate(back * 10 * a.fall, 0)
  }
  if (!still) {
    const m = FOE_MOTION[art.shape] || 'breathe'
    if (m === 'float') {
      sc.translate(0, -4 - 5 * Math.sin(t * 1.8))
      sc.translate(0, -size / 2)
      sc.rotate(0.05 * Math.sin(t * 1.3))
      sc.translate(0, size / 2)
    } else if (m === 'sway') {
      sc.rotate(0.045 * Math.sin(t * 1.5))
    } else if (m === 'buzz') {
      sc.translate(Math.sin(t * 47) * 1.3, Math.cos(t * 39) * 0.6)
    } else if (m === 'hop') {
      const k = Math.max(0, Math.sin(t * 3.4))
      sc.translate(0, -k * k * 7)
      sc.scale(1 + (1 - k) * 0.03, 1 - (1 - k) * 0.03)
    } else {
      const k = Math.sin(t * 2.6)
      sc.scale(1 - 0.025 * k, 1 + 0.045 * k)
    }
  }
  if (flip) sc.scale(-1, 1)
  sc.translate(-size / 2, -size)
  Art.draw(sc, 'enemy', art, size, { blink: foe.blink && !a.fall })
  sc.restore()
}

/**
 * 造型包的怪物：站著、走進來、攻擊、被打、倒下照造型包的動作播；沒有被打、倒下的動作就用原本的往後退、往後倒。
 * 圖照比例放進 size 的框裡（太寬的縮小），pack.json 的 scale 再放大縮小。
 */
function drawSkinFoe(art, cx, by, size, flip, a = {}) {
  const A = art.anims
  let anim = A.idle
  let t = performance.now() / 1000
  let once = false
  if (a.fall && A.die) {
    anim = A.die
    t = a.fall * SkinArt.duration(A.die)
    once = true
  } else if (a.knock && A.hit) {
    anim = A.hit
    t = 0
  } else if (a.attack !== undefined && A.attack) {
    anim = A.attack
    t = a.attack
    once = true
  } else if (a.walking && A.walk) anim = A.walk
  const asp = SkinArt.aspect(art.pack, anim.sheet)
  const h = Math.min(170, (size * (art.size || 1)) / Math.max(1, asp))
  const seed = play ? play.b.t / 1000 + play.i * 31 + 7 : enc ? enc.b.t / 1000 : 0 // 每一下挑一次版本
  const back = a.back || 1
  sc.save()
  sc.translate(cx, by)
  if (a.knock) sc.translate(back * 14 * a.knock, 0)
  if (a.fall && !A.die) {
    sc.rotate(back * 0.9 * a.fall)
    sc.translate(back * 10 * a.fall, 0)
  }
  SkinArt.drawAnim(sc, art.pack, anim, t, 0, 0, h, flip ? -1 : 1, once, seed)
  sc.restore()
}

const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
const reduceMotion = () => reduceMotionQuery.matches

function drawEncounter() {
  const e = enc
  const def = D.ENEMIES[e.b.enemy.id]
  const size = e.boss ? 96 : 80 // 跟縮小後的吉祥物差不多大；戰鬥畫面的敵人還是 120
  const start = e.side > 0 ? W + size : -size
  const pd = puppetDef()
  let ex
  let mx = e.x0
  if (e.t < ENC.walk) {
    ex = lerp(start, e.stopX, easeOut(e.t / ENC.walk))
  } else {
    // 兩邊互相衝過去，撞在中間
    const k = easeIn(clamp((e.t - ENC.rush) / (ENC.bump - ENC.rush), 0, 1))
    ex = e.stopX - e.side * 62 * k
    mx = e.x0 + e.side * 62 * k
  }
  const afterBump = e.t - ENC.bump
  const shake = afterBump > 0 && afterBump < 0.3 ? Math.sin(afterBump * 90) * 5 : 0
  // 敵人走路的時候上下晃
  const walkBob = e.t < ENC.walk ? -Math.abs(Math.sin(e.t * 14)) * 5 : 0
  const enemyY = pd.kind === 'swim' ? e.y + 10 : e.y

  drawPuppet(mx + shake, e.y, ROAM_K, { dir: e.side, look: e.side, shadow: pd.kind === 'crawl' || (pd.kind === 'fly' && roam.mode === 'ground') })
  // 敵人的圖都朝右；從右邊進來就翻過來，面向吉祥物。撞到之後往後彈一下
  const knock = afterBump > 0 ? Math.max(0, Math.sin(clamp(afterBump / 0.35, 0, 1) * Math.PI)) * 0.7 : 0
  drawFoe(def.art, ex - shake, enemyY + walkBob, size, e.side > 0, { knock, back: e.side, walking: e.t < ENC.walk })

  // 「！」
  const headY = e.y - pd.top * pd.scale * ROAM_K
  if (e.t > ENC.notice && e.t < ENC.bump) {
    const k = clamp((e.t - ENC.notice) / 0.15, 0, 1)
    sc.save()
    sc.translate(e.x0 + e.side * 18, Math.max(30, headY - 22 - 6 * Math.sin(k * Math.PI)))
    sc.scale(k, k)
    bubble(e.boss ? '!!' : '!', e.boss ? '#ff5a6a' : '#3b2f2a')
    sc.restore()
  }
  if (e.boss && e.t > 0.3 && e.t < ENC.bump) banner('頭目出現！', clamp((e.t - 0.3) / 0.2, 0, 1))
  // 撞到：星星
  if (afterBump > 0 && afterBump < 0.35) burst((mx + ex) / 2, e.y - 40, afterBump / 0.35)
  // 白光，接著黑條收起來
  if (e.t > ENC.bump) {
    const k = e.t < ENC.flash ? (e.t - ENC.bump) / (ENC.flash - ENC.bump) : 1
    sc.fillStyle = `rgba(255,255,255,${(0.9 * Math.sin((k * Math.PI) / 2)).toFixed(3)})`
    sc.fillRect(0, 0, W, H)
  }
  if (e.t > ENC.flash) drawStripes((e.t - ENC.flash) / (ENC.close - ENC.flash))
}

function bubble(text, color) {
  sc.fillStyle = '#ffffff'
  sc.strokeStyle = '#3b2f2a'
  sc.lineWidth = 2.5
  sc.beginPath()
  sc.roundRect(-17, -20, 34, 32, 10)
  sc.moveTo(-5, 12)
  sc.lineTo(0, 20)
  sc.lineTo(5, 12)
  sc.fill()
  sc.stroke()
  sc.fillStyle = '#ffffff'
  sc.fillRect(-4, 9, 8, 4) // 蓋掉尾巴跟框的接縫
  sc.fillStyle = color
  sc.font = 'bold 22px "Segoe UI", sans-serif'
  sc.textAlign = 'center'
  sc.textBaseline = 'middle'
  sc.fillText(text, 0, -3)
}

function banner(text, k) {
  sc.save()
  sc.globalAlpha = k
  sc.fillStyle = 'rgba(40,20,30,0.75)'
  sc.fillRect(0, 14, W, 34)
  sc.fillStyle = '#ffd23d'
  sc.font = 'bold 20px "Segoe UI", "Microsoft JhengHei", sans-serif'
  sc.textAlign = 'center'
  sc.textBaseline = 'middle'
  sc.fillText(text, W / 2 + (1 - k) * 40, 31)
  sc.restore()
}

/** 撞到時冒出來的星星。k 0 → 1。 */
function burst(x, y, k) {
  sc.save()
  sc.translate(x, y)
  sc.globalAlpha = 1 - k
  const r = 14 + k * 26
  sc.fillStyle = '#ffd23d'
  sc.strokeStyle = '#3b2f2a'
  sc.lineWidth = 2
  sc.beginPath()
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU
    const rr = i % 2 ? r * 0.45 : r
    sc.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
  }
  sc.closePath()
  sc.fill()
  sc.stroke()
  sc.restore()
}

// ---------------------------------------------------------------- 戰鬥

/** intro：從遇敵接過來的，黑條先打開再開始打。 */
function startBattle(b, intro) {
  if (!b || !D.ENEMIES[b.enemy.id]) return
  // 戰鬥時站在左邊的台子上：飛的先降落，游的浮在台子上方
  if (puppetDef().kind === 'fly') {
    roam.mode = 'ground'
    roam.legs = 'stand'
    roam.spread = 0
  }
  roam.dir = 1
  roam.look = 1
  play = { b, i: -1, t: 0, hpA: b.me.hp, hpB: b.enemy.maxHp, fx: [], end: 0, lunge: null, wait: intro ? 0.9 : 0.3, intro: intro ? 0.45 : 0 }
}

const TURN = 0.75 // 一下多久（秒）

function stepBattle(dt) {
  if (!play) return
  const lunging = play.lunge === 'a' && play.t < TURN * 0.6
  animInPlace(dt, lunging ? 160 : 0)
  if (play.wait > 0) {
    play.wait -= dt
    play.intro = Math.max(0, play.intro - dt)
    return
  }
  play.t += dt
  for (const f of play.fx) f.t += dt
  play.fx = play.fx.filter((f) => f.t < 1.1)
  if (play.i < play.b.turns.length - 1) {
    if (play.t >= TURN || play.i < 0) {
      play.t = 0
      play.i++
      const turn = play.b.turns[play.i]
      play.lunge = turn.who
      play.hpA = turn.hpA
      play.hpB = turn.hpB
      const x = turn.who === 'a' ? 560 : 160
      const text = turn.miss ? '閃開了！' : `${turn.crit ? '爆擊！' : ''}-${turn.dmg}`
      play.fx.push({ x, y: 104, text, crit: turn.crit, miss: turn.miss, t: 0 }) // 從頭上往上飄，不要壓到血條
    }
  } else {
    play.end += dt
    if (hold && hold.b === play.b && play.end >= REVEAL_AFTER) reveal()
    if (play.end > 3.2) {
      // 打完：回到閒逛，吉祥物從剛剛站的地方繼續
      play = null
      roam.x = 160
      roam.y = puppetDef().kind === 'swim' ? battleY() : GROUND
      roam.target = null
      roam.wait = 1.2
      fadeIn = tab === 'map' ? 0.5 : 0 // 在別的分頁打完的：切回來不要再閃一次白光
    }
  }
}

/** 戰鬥時吉祥物腳底的高度：站在台子上；游的浮在台子上方。 */
function battleY() {
  return puppetDef().kind === 'swim' ? GROUND - 34 : GROUND - 4
}

function drawBattle() {
  const b = play.b
  const lungeK = play.lunge ? Math.sin(Math.min(1, play.t / (TURN * 0.6)) * Math.PI) : 0
  const hitBy = play.i >= 0 ? b.turns[play.i] : null
  const shake = (who) => (hitBy && !hitBy.miss && hitBy.who !== who && play.t < 0.3 ? Math.sin(play.t * 80) * 4 : 0)

  // 站的台子；有背景圖的改成淡淡的影子（實心的台子會蓋住背景的地面）
  const foeAt = D.ENEMIES[b.enemy.id]
  const onImage = foeAt && bgImage(foeAt.region, foeAt.layer)
  sc.fillStyle = onImage ? 'rgba(20,16,30,0.22)' : bgColors(S.region)[2]
  for (const x of [160, 560]) {
    sc.beginPath()
    if (onImage) sc.ellipse(x, GROUND, 80, 13, 0, 0, TAU)
    else sc.ellipse(x, GROUND, 110, 20, 0, 0, TAU)
    sc.fill()
  }
  // 吉祥物
  const mx = 160 + (play.lunge === 'a' ? lungeK * 60 : 0) + shake('a')
  sc.save()
  if (b.result === 'lose' && play.end > 0) sc.globalAlpha = 0.6
  drawPuppet(mx, battleY(), 1.2, { dir: 1, look: 1, shadow: puppetDef().kind !== 'swim' })
  sc.restore()
  // 敵人
  const ex = 560 - (play.lunge === 'b' ? lungeK * 60 : 0) + shake('b')
  const hitMe = hitBy && hitBy.who === 'a' && !hitBy.miss
  const flash = hitMe && play.t < 0.25
  // 被打到：往後退、往後仰，再彈回來（爆擊退得比較多）；被打倒：往後倒、慢慢消失
  const knock = hitMe ? Math.max(0, Math.sin(clamp(play.t / 0.45, 0, 1) * Math.PI)) * (hitBy.crit ? 1.3 : 1) : 0
  const dying = play.i === b.turns.length - 1 && b.result === 'win' && play.end > 0
  sc.save()
  if (dying) sc.globalAlpha = Math.max(0, 1 - play.end * 1.5)
  if (flash) sc.globalAlpha *= 0.45
  const foeAttack = play.lunge === 'b' && play.t < TURN * 0.6 ? play.t : undefined
  drawFoe(D.ENEMIES[b.enemy.id].art, ex, 172, 120, true, { knock: dying ? 0 : knock, fall: dying ? Math.min(1, play.end * 2.5) : 0, back: 1, attack: foeAttack })
  sc.restore()
  // 血條
  hpBar(24, 16, mname(S.active), play.hpA, b.me.maxHp, false)
  hpBar(W - 284, 16, `${b.enemy.boss ? '👑 ' : ''}${b.enemy.name} Lv.${b.enemy.level}`, play.hpB, b.enemy.maxHp, true)
  // 傷害數字
  for (const f of play.fx) {
    sc.save()
    sc.globalAlpha = Math.max(0, 1 - f.t / 1.1)
    sc.font = `bold ${f.crit ? 24 : 20}px "Segoe UI", "Microsoft JhengHei", sans-serif`
    sc.textAlign = 'center'
    sc.lineWidth = 4
    sc.strokeStyle = 'rgba(30,24,40,0.85)'
    sc.fillStyle = f.miss ? '#ffffff' : f.crit ? '#ffd23d' : '#ff8a9a'
    const y = f.y - f.t * 30
    sc.strokeText(f.text, f.x, y)
    sc.fillText(f.text, f.x, y)
    sc.restore()
  }
  // 結果
  if (play.end > 0) {
    const text = { win: '勝利！', lose: b.enemy.boss ? '輸了…去睡覺' : '撤退…', draw: '平手' }[b.result]
    sc.save()
    sc.textAlign = 'center'
    sc.font = 'bold 34px "Segoe UI", "Microsoft JhengHei", sans-serif'
    sc.lineWidth = 6
    sc.strokeStyle = 'rgba(30,24,40,0.85)'
    sc.fillStyle = b.result === 'win' ? '#ffd23d' : '#ffffff'
    sc.strokeText(text, W / 2, 104)
    sc.fillText(text, W / 2, 104)
    if (b.rewards.length) {
      sc.font = 'bold 14px "Segoe UI", "Microsoft JhengHei", sans-serif'
      sc.lineWidth = 4
      sc.fillStyle = '#ffffff'
      const r = b.rewards.join('　')
      sc.strokeText(r, W / 2, 132)
      sc.fillText(r, W / 2, 132)
    }
    sc.restore()
  }
  // 黑條打開
  if (play.intro > 0) drawStripes(play.intro / 0.45)
}

// ---------------------------------------------------------------- 背景

/**
 * 背景：造型包有給背景圖就畫圖（地面在離下緣大約 16% 的地方，跟 GROUND 對齊）；
 * 沒有的照顏色畫：天空有雲飄過、遠方的山丘；大地有遠山和地面的草；水域有光線、泡泡、沙地、水草。
 */
function drawBg(region, layer, t, dark) {
  const b = bgImage(region, layer)
  if (b) {
    sc.save()
    sc.imageSmoothingQuality = 'high'
    sc.drawImage(b.img, ...bgSource(b), 0, 0, W, H)
    sc.restore()
    if (dark) {
      sc.fillStyle = 'rgba(20,16,40,0.35)'
      sc.fillRect(0, 0, W, H)
    }
    return
  }
  const [top, mid, ground] = bgColors(region)
  region = sceneOf(region)
  const g = sc.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, top)
  g.addColorStop(1, mid)
  sc.fillStyle = g
  sc.fillRect(0, 0, W, H)
  sc.save()
  if (region === 'sky') {
    for (let i = 0; i < 4; i++) {
      const x = ((i * 230 + t * (10 + i * 4)) % (W + 200)) - 100
      cloud(x, 34 + (i % 3) * 26, 0.7 + (i % 2) * 0.35)
    }
    sc.fillStyle = ground
    sc.globalAlpha = 0.55
    hills(186, 14, 0.012, 0)
    sc.globalAlpha = 1
    hills(196, 8, 0.02, 2)
  } else if (region === 'land') {
    sc.fillStyle = '#e8cfa0'
    sc.beginPath()
    sc.moveTo(0, 150)
    for (const [x, y] of [[90, 96], [170, 132], [260, 84], [380, 140], [470, 100], [580, 138], [660, 92], [W, 128]]) sc.lineTo(x, y)
    sc.lineTo(W, H)
    sc.lineTo(0, H)
    sc.fill()
    sc.fillStyle = ground
    sc.fillRect(0, GROUND - 6, W, H)
    sc.strokeStyle = '#8fae5a'
    sc.lineWidth = 2
    for (let x = 18; x < W; x += 47) {
      const y = GROUND + 4 + ((x * 7) % 18)
      sc.beginPath()
      sc.moveTo(x - 4, y)
      sc.lineTo(x - 6, y - 7)
      sc.moveTo(x, y)
      sc.lineTo(x, y - 9)
      sc.moveTo(x + 4, y)
      sc.lineTo(x + 6, y - 7)
      sc.stroke()
    }
  } else {
    // 水面的光線
    sc.fillStyle = 'rgba(255,255,255,0.18)'
    for (let i = 0; i < 4; i++) {
      const x = 80 + i * 190 + Math.sin(t * 0.4 + i) * 20
      sc.beginPath()
      sc.moveTo(x, 0)
      sc.lineTo(x + 40, 0)
      sc.lineTo(x - 30, H)
      sc.lineTo(x - 90, H)
      sc.fill()
    }
    // 泡泡
    sc.strokeStyle = 'rgba(255,255,255,0.7)'
    sc.lineWidth = 1.5
    for (let i = 0; i < 9; i++) {
      const y = H - ((t * (16 + (i % 3) * 6) + i * 53) % (H + 20))
      const x = 40 + i * 79 + Math.sin(t * 1.5 + i) * 6
      sc.beginPath()
      sc.arc(x, y, 2.5 + (i % 3), 0, TAU)
      sc.stroke()
    }
    // 沙地
    sc.fillStyle = '#e8d6a8'
    sc.beginPath()
    sc.moveTo(0, H)
    for (let x = 0; x <= W; x += 30) sc.lineTo(x, 188 + Math.sin(x / 70) * 5)
    sc.lineTo(W, H)
    sc.fill()
    // 水草
    sc.strokeStyle = '#4c9a6a'
    sc.lineWidth = 4
    sc.lineCap = 'round'
    for (const x of [30, 250, 470, 690]) {
      sc.beginPath()
      sc.moveTo(x, 194)
      sc.quadraticCurveTo(x + Math.sin(t * 1.2 + x) * 10, 170, x + Math.sin(t * 1.2 + x + 1) * 6, 150)
      sc.stroke()
    }
  }
  sc.restore()
  if (dark) {
    sc.fillStyle = 'rgba(20,16,40,0.35)'
    sc.fillRect(0, 0, W, H)
  }
}

function cloud(x, y, s) {
  sc.fillStyle = 'rgba(255,255,255,0.9)'
  sc.beginPath()
  sc.ellipse(x, y, 34 * s, 12 * s, 0, 0, TAU)
  sc.ellipse(x - 16 * s, y - 6 * s, 16 * s, 12 * s, 0, 0, TAU)
  sc.ellipse(x + 10 * s, y - 10 * s, 20 * s, 15 * s, 0, 0, TAU)
  sc.fill()
}

function hills(base, amp, freq, phase) {
  sc.beginPath()
  sc.moveTo(0, H)
  for (let x = 0; x <= W; x += 20) sc.lineTo(x, base - Math.abs(Math.sin(x * freq + phase)) * amp)
  sc.lineTo(W, H)
  sc.fill()
}

// ---------------------------------------------------------------- 閒逛的畫面

function drawRoam(t) {
  const m = me()
  const resting = m.restT > 0
  const def = puppetDef()
  const flying = def.kind === 'fly' && roam.mode === 'air'
  // 飛在空中：地上一個淡淡的影子，飛越高越小
  if (flying) {
    const lift = GROUND - roam.y
    sc.fillStyle = 'rgba(40,30,20,0.14)'
    sc.beginPath()
    sc.ellipse(roam.x, GROUND + 4, Math.max(10, 30 - lift / 5), 5, 0, 0, TAU)
    sc.fill()
  }
  // 游泳時身後的泡泡
  if (def.kind === 'swim') {
    sc.strokeStyle = 'rgba(255,255,255,0.8)'
    sc.lineWidth = 1.5
    for (const b of roam.bubbles) {
      sc.globalAlpha = Math.max(0, b.life)
      sc.beginPath()
      sc.arc(b.x, b.y, b.r, 0, TAU)
      sc.stroke()
    }
    sc.globalAlpha = 1
  }
  const hopY = roam.hop > 0 ? -Math.sin((roam.hop / 0.5) * Math.PI) * 14 : 0
  drawPuppet(roam.x, roam.y + hopY, ROAM_K, { resting, shadow: def.kind === 'crawl' || (def.kind === 'fly' && !flying && hopY === 0) })
  miniHp(m.hp, m.stats.maxHp)
  const headY = roam.y - def.top * def.scale * ROAM_K
  if (resting) {
    sc.fillStyle = '#5a5480'
    sc.font = 'bold 20px "Segoe UI", sans-serif'
    sc.fillText('Z', roam.x + 30, headY - 4 + Math.sin(t * 2) * 4)
    sc.font = 'bold 14px "Segoe UI", sans-serif'
    sc.fillText('z', roam.x + 46, headY - 20 + Math.sin(t * 2 + 1) * 4)
  }
  // 挖到東西冒出來的圖示
  for (const p of roam.pops) {
    const k = p.t / 1.6
    sc.save()
    sc.globalAlpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25
    const y = Math.max(22, headY - 22 - easeOut(Math.min(1, k * 2)) * 18)
    sc.fillStyle = RARITY_COLOR[p.rarity] || RARITY_COLOR[0]
    sc.beginPath()
    sc.arc(roam.x, y, 16 + Math.sin(k * Math.PI) * 3, 0, TAU)
    sc.globalAlpha *= 0.45
    sc.fill()
    sc.globalAlpha /= 0.45
    sc.font = '20px "Segoe UI Emoji", sans-serif'
    sc.textAlign = 'center'
    sc.textBaseline = 'middle'
    sc.fillText(p.icon, roam.x, y + 1)
    sc.restore()
  }
}

/** 閒逛時左上角小小的體力條（大的血條是戰鬥時才用，不然會擋到飛高的吉祥物）。 */
function miniHp(hp, max) {
  const k = clamp(hp / max, 0, 1)
  sc.save()
  sc.fillStyle = 'rgba(255,255,255,0.8)'
  sc.beginPath()
  sc.roundRect(12, 10, 150, 22, 11)
  sc.fill()
  sc.fillStyle = '#3b2f2a'
  sc.font = 'bold 11px "Segoe UI", "Microsoft JhengHei", sans-serif'
  sc.textBaseline = 'middle'
  sc.fillText('體力', 22, 21)
  sc.fillStyle = '#e8e2dc'
  sc.beginPath()
  sc.roundRect(52, 17, 100, 8, 4)
  sc.fill()
  sc.fillStyle = k > 0.5 ? '#6cc04a' : k > 0.2 ? '#f2c641' : '#ff6a6a'
  sc.beginPath()
  sc.roundRect(52, 17, Math.max(4, 100 * k), 8, 4)
  sc.fill()
  sc.restore()
}

function drawStage(now) {
  if (!S) return
  const dark = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  const t = now / 1000
  // 打的時候用那隻敵人所在的那一層（重播上一場也對），閒逛時用現在選的那一層
  const cur = play ? play.b : enc ? enc.b : null
  const foe = cur && D.ENEMIES[cur.enemy.id]
  drawBg(foe ? foe.region : S.region, foe ? foe.layer : me().prog.layer, t, dark)
  if (play) drawBattle()
  else if (enc) drawEncounter()
  else drawRoam(t)
  if (fadeIn > 0) {
    sc.fillStyle = `rgba(255,255,255,${((fadeIn / 0.5) * 0.8).toFixed(3)})`
    sc.fillRect(0, 0, W, H)
  }
}

function hpBar(x, y, name, hp, max, right) {
  sc.save()
  sc.fillStyle = 'rgba(255,255,255,0.88)'
  sc.strokeStyle = '#3b2f2a'
  sc.lineWidth = 2
  sc.beginPath()
  sc.roundRect(x, y, 260, 40, 10)
  sc.fill()
  sc.stroke()
  // 名字靠外側、體力數字靠內側（右邊那條反過來）
  sc.fillStyle = '#3b2f2a'
  sc.font = 'bold 13px "Segoe UI", "Microsoft JhengHei", sans-serif'
  sc.textAlign = right ? 'right' : 'left'
  sc.fillText(name, right ? x + 250 : x + 10, y + 16)
  sc.textAlign = right ? 'left' : 'right'
  sc.font = '11px "Segoe UI", sans-serif'
  sc.fillText(`${Math.round(hp)} / ${Math.round(max)}`, right ? x + 10 : x + 250, y + 16)
  const k = Math.max(0, Math.min(1, hp / max))
  sc.fillStyle = '#e8e2dc'
  sc.beginPath()
  sc.roundRect(x + 10, y + 23, 240, 9, 5)
  sc.fill()
  sc.fillStyle = k > 0.5 ? '#6cc04a' : k > 0.2 ? '#f2c641' : '#ff6a6a'
  sc.beginPath()
  sc.roundRect(x + 10, y + 23, Math.max(4, 240 * k), 9, 5)
  sc.fill()
  sc.restore()
}

let lastFrame = performance.now()
let lastActive = null
function frame(now) {
  requestAnimationFrame(frame)
  // 戰鬥在別的分頁也照樣往下打（只是不畫），打完才放出結果；切回來會接著播
  runBattle(now)
  checkHold()
  if (tab !== 'map' || document.hidden || !S) {
    lastFrame = now
    return
  }
  // 換了角色：從頭開始（位置、動作參數是上一隻的）
  if (lastActive !== S.active) {
    lastActive = S.active
    Object.assign(roam, { x: 160, y: puppetDef().kind === 'swim' ? 140 : GROUND, mode: 'ground', target: null, vx: 0, vy: 0, speed: 0, wait: 1, spread: 0, tilt: 0, bubbles: [] })
    play = null
    enc = null
  }
  // 動作跟桌面一樣是連續的，照螢幕的更新率畫（最多 60 格）
  if (now - lastFrame < 15) return
  const dt = Math.min(0.1, (now - lastFrame) / 1000)
  lastFrame = now
  fadeIn = Math.max(0, fadeIn - dt)
  stepFoe(dt)
  if (!play && !enc) stepRoam(dt, me().restT > 0)
  drawStage(now)
}

/**
 * 遇敵和戰鬥照真實時間往下走，不管在哪個分頁（frame 每一格、視窗縮小時每秒的 setInterval 都會叫）。
 * 一次隔很久（縮小時）就切成小段一段一段走，一下一下照順序打完。
 */
let battleAt = performance.now()
function runBattle(now) {
  if (!play && !enc) {
    battleAt = now
    return
  }
  let dt = Math.min(60, Math.max(0, (now - battleAt) / 1000))
  battleAt = now
  while (dt > 0 && (play || enc)) {
    const step = Math.min(0.05, dt)
    dt -= step
    stepEncounter(step)
    stepBattle(step)
  }
}

// ---------------------------------------------------------------- 背包

function bagFiltered() {
  let list = S.bag
  if (ui.bagGroup === 'excl') list = list.filter((x) => x.kind !== 'acc' && (!ui.bagWho || x.owner === ui.bagWho))
  else if (ui.bagGroup === 'acc') list = list.filter((x) => x.kind === 'acc' && (!ui.bagWho || x.region === ui.bagWho))
  return list
}

function tileHTML(it) {
  return `<button type="button" class="tile r${it.rarity}" data-action="item" data-id="${it.id}" title="${esc(itemName(it))}（${rname(it.rarity)}）">
    ${it.locked ? '<span class="lock">🔒</span>' : ''}
    ${it.isNew ? '<span class="new">新</span>' : ''}
    ${it.plus ? `<span class="plus">+${it.plus}</span>` : ''}
    ${img(gearIcon(it, 44), 44)}
    <span class="tname">${esc(it.name)}</span>
  </button>`
}

function renderBag() {
  const list = bagFiltered()
  const full = S.bag.length >= D.BAG_SIZE
  let whoOptions = ''
  if (ui.bagGroup === 'excl') {
    whoOptions = `<select class="small" data-action="bagWho"><option value="">每一隻</option>${vMascots().map((id) => `<option value="${id}" ${ui.bagWho === id ? 'selected' : ''}>${esc(mname(id))}</option>`).join('')}</select>`
  } else if (ui.bagGroup === 'acc') {
    whoOptions = `<select class="small" data-action="bagWho"><option value="">每張地圖</option>${vRegions().map((r) => `<option value="${r}" ${ui.bagWho === r ? 'selected' : ''}>${esc(D.REGIONS[r].series)}（${esc(D.REGIONS[r].name)}）</option>`).join('')}</select>`
  }
  const sorts = [['rarity', '稀有度'], ['plus', '強化等級'], ['score', '強度'], ['slot', '裝備欄位'], ['time', '拿到的時間']]
  const mats = D.REGION_ORDER.flatMap((r) => [D.REGIONS[r].materials.common, D.REGIONS[r].materials.rare])
    .map((mt) => `<span class="mat">${img(matIcon(mt.id, 26), 26)}${esc(mt.name)} <b>${(S.materials[mt.id] || 0).toLocaleString()}</b></span>`).join('')

  setHTML($('#panel-bag'), `
    <section class="card">
      <div class="toolbar">
        <div class="group">
          <div class="seg">
            ${[['all', '全部'], ['excl', '專屬'], ['acc', '通用']].map(([v, n]) => `<button type="button" data-action="bagGroup" data-value="${v}" class="${ui.bagGroup === v ? 'on' : ''}">${n}</button>`).join('')}
          </div>
          ${whoOptions}
        </div>
        <div class="group">
          <span class="count ${full ? 'full' : ''}">${S.bag.length} / ${D.BAG_SIZE}</span>
          <button type="button" class="btn small" data-action="cleanup">🧹 清理包包</button>
        </div>
      </div>
      <div class="toolbar">
        <div class="group">
          <span class="note">排序</span>
          <select class="small" data-action="sort">${sorts.map(([v, n]) => `<option value="${v}" ${S.settings.sortKey === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <button type="button" class="btn small" data-action="sort-now">整理</button>
          <label class="check inline"><input type="checkbox" data-action="keepSorted" ${S.settings.keepSorted ? 'checked' : ''} /><span><small>一直保持排好</small></span></label>
        </div>
        <div class="group">
          <span class="note">新裝備自動分解</span>
          <select class="small" data-action="autoSalvage">
            ${[['off', '不要'], ['common', '普通'], ['rare', '稀有以下']].map(([v, n]) => `<option value="${v}" ${S.settings.autoSalvage === v ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>
      </div>
      ${full ? '<p class="note danger">背包滿了：新掉的普通、稀有裝備會直接分解成材料，史詩以上先放進暫存區。</p>' : ''}
    </section>
    ${S.pending.length ? `<section class="card"><h2><span class="h-icon" aria-hidden="true">📦</span>暫存區 <span class="note">${S.pending.length} / ${D.PENDING_SIZE}・背包滿時先放這裡的史詩、傳說裝備</span></h2><div class="grid">${S.pending.map(tileHTML).join('')}</div></section>` : ''}
    <section class="card">
      ${list.length ? `<div class="grid">${list.map(tileHTML).join('')}</div>` : '<div class="empty">這裡還沒有裝備。打贏敵人有機會掉，頭目一定會掉。</div>'}
    </section>
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🧱</span>材料 <span class="note">夥伴探險、分解裝備得到，拿來強化裝備</span></h2>
      <div class="mats">${mats}</div>
    </section>`)
}

// ---------------------------------------------------------------- 圖鑑

/** 打開圖鑑那一刻還沒看過的收藏品：這次看圖鑑的期間都標「新」，切走再回來才消失。 */
let bookNew = new Set()

function renderBook() {
  const region = vRegions().includes(ui.bookRegion) ? ui.bookRegion : S.region
  const reg = D.REGIONS[region]
  const map = D.MAPS[region]
  const have = (tr) => S.collection[tr.id] > 0
  const got = map.reduce((n, L) => n + L.treasures.filter(have).length, 0)
  const mapTotal = map.reduce((n, L) => n + L.treasures.length, 0)
  // 集滿整張地圖的稱號只有原本的三張地圖有（成就），造型包的地圖沒有
  const titled = !reg.pack
  const gotHard = map.filter((L) => L.hard && have(L.hard)).length
  const all = D.REGION_ORDER.reduce((n, r) => n + D.MAPS[r].reduce((k, L) => k + L.treasures.filter(have).length + (L.hard && have(L.hard) ? 1 : 0), 0), 0)
  const total = Object.keys(D.TREASURES).length
  const silhouette = getComputedStyle(document.documentElement).getPropertyValue('--switch-off').trim() || '#999'
  // 一格收藏品；hard 是困難限定的（第五格，金色雙框、標「困難限定」）
  const entry = (tr, r, hard) => {
    const n = S.collection[tr.id] || 0
    const label = hard ? '困難限定' : rname(r)
    return n
      ? `<button type="button" class="entry r${r} ${hard ? 'hard' : ''}" data-action="entry" data-id="${tr.id}">${bookNew.has(tr.id) ? '<span class="new">新</span>' : ''}${img(treasureIcon(tr.id, 50), 50)}<span class="ename">${esc(tr.name)}</span><span class="rtext">${label}${n > 1 ? ` ×${n}` : ''}</span></button>`
      : `<button type="button" class="entry unknown r${r} ${hard ? 'hard' : ''}" data-action="entry" data-id="${tr.id}">${img(treasureIcon(tr.id, 50, silhouette), 50)}<span class="ename">？？？</span><span class="rtext">${label}</span></button>`
  }
  const rows = map.map((L, li) => {
    const done = L.treasures.every(have)
    return `<div class="book-layer">
      <div class="book-name">第 ${li + 1} 層<span>${esc(L.name)}</span>${done ? '<small class="done">✅ 集滿：幸運 +2%</small>' : `<small>${L.treasures.filter(have).length} / ${L.treasures.length}</small>`}</div>
      ${L.treasures.map((tr) => entry(tr, tr.rarity, false)).join('')}
      ${L.hard ? entry(L.hard, 3, true) : ''}
    </div>`
  }).join('')
  setHTML($('#panel-book'), `
    <section class="card">
      <div class="toolbar">
        <div class="seg">${vRegions().map((r) => `<button type="button" data-action="bookRegion" data-value="${r}" class="${r === region ? 'on' : ''}">${esc(D.REGIONS[r].name)}</button>`).join('')}</div>
        <span class="note">這張地圖 <b>${got}</b> / ${mapTotal}・困難限定 <b>${gotHard}</b> / ${map.filter((L) => L.hard).length}・全部 <b>${all}</b> / ${total}</span>
      </div>
      ${got === mapTotal ? `<p class="note good">🏅 集滿了！${titled ? `得到稱號「${esc(reg.title)}」` : ''}</p>` : `<p class="note">${esc(reg.name)}的收藏品要派${esc(reg.mascots.map(mname).join('、'))}去探險才挖得到。集滿一層，這張地圖的吉祥物幸運 +2%${titled ? '；集滿整張地圖有稱號' : ''}。最右邊一排是困難以上的輪次才挖得到的（不算在集滿裡）。同一種多的可以到「兌換」換成點數。</p>`}
    </section>
    <section class="card">${rows}</section>`)
}

// ---------------------------------------------------------------- 成就

/** 成就分頁：上面選要戴的稱號，下面照分類列出每個成就的進度。下拉選單開著的時候先不重畫。 */
function renderAch() {
  const panel = $('#panel-ach')
  if (panel.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return
  const done = D.ACHIEVEMENTS.filter((a) => S.achievements[a.id])
  const cur = S.settings.title || 'auto'
  const opts = [['auto', '自動（集滿現在這張地圖就戴那張地圖的收藏家）'], ['none', '不戴']]
    .concat(done.map((a) => [a.id, a.title]))
    .map(([v, n]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(n)}</option>`).join('')
  const worn = wornTitle()
  const row = (a) => {
    const t = S.achievements[a.id]
    const v = Math.min(a.goal, S.achStats[a.stat] || 0)
    const d = t ? new Date(t) : null
    const when = d ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} 達成` : `${v.toLocaleString()} / ${a.goal.toLocaleString()}`
    return `<div class="ach ${t ? 'done' : ''}">
      <span class="ach-icon" aria-hidden="true">${t ? '🏆' : '🔒'}</span>
      <span class="ach-text"><b>${esc(a.title)}</b><small>${esc(a.desc)}・收藏點數 +${a.points}</small>
        <span class="ach-prog"><span class="bar"><span data-w="${((v / a.goal) * 100).toFixed(1)}"></span></span><span class="bar-num">${when}</span></span>
      </span>
    </div>`
  }
  const groups = D.ACH_GROUPS.map(([g, name]) => {
    const list = D.ACHIEVEMENTS.filter((a) => a.group === g)
    return `<section class="card">
      <h2>${name} <span class="note">${list.filter((a) => S.achievements[a.id]).length} / ${list.length}</span></h2>
      <div class="ach-grid">${list.map(row).join('')}</div>
    </section>`
  }).join('')
  setHTML(panel, `
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🏅</span>稱號 <span class="note">達成 ${done.length} / ${D.ACHIEVEMENTS.length} 個成就</span></h2>
      <div class="tr-form">
        <select class="small" data-action="title" aria-label="戴哪個稱號">${opts}</select>
        <span class="note">${worn ? `現在戴著「${esc(worn)}」，顯示在名字旁邊` : '現在沒有戴稱號'}</span>
      </div>
      <p class="note">達成成就就解鎖同名的稱號，另外送收藏點數（可以到「兌換」用）。換哪隻吉祥物都戴同一個稱號。</p>
    </section>
    ${groups}`)
}

// ---------------------------------------------------------------- 兌換

/** 兌換分頁：多的收藏品換成點數，點數換材料、裝備、經驗。下拉選單開著的時候先不重畫（不然選單會被收起來）。 */
function renderTrade() {
  const panel = $('#panel-trade')
  if (panel.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return
  const sh = S.shop
  const pts = S.points
  const ti = S.tradeIn
  const can = (cost) => (S.enabled && pts >= cost ? '' : 'disabled')
  const who = (action, cur) => `<select class="small" data-action="${action}" aria-label="給誰">${vMascots().map((id) => `<option value="${id}" ${cur === id ? 'selected' : ''}>${esc(mname(id))}${id === S.active ? '（桌面上）' : ''}</option>`).join('')}</select>`

  // 材料：選一張地圖，普通材料和稀有材料各一列
  const region = vRegions().includes(ui.tradeRegion) ? ui.tradeRegion : S.region
  const matRow = (kind) => {
    const mt = D.REGIONS[region].materials[kind]
    const def = sh.mats[kind]
    return `<div class="tr-row">
      <span class="mat">${img(matIcon(mt.id, 26), 26)}${esc(mt.name)} ×${def.qty}<small class="note">（有 ${(S.materials[mt.id] || 0).toLocaleString()}）</small></span>
      <span class="tr-cost">${def.cost} 點</span>
      <span class="buttons">
        <button type="button" class="btn small" data-action="buy-mat" data-kind="${kind}" data-times="1" ${can(def.cost)}>換 1 份</button>
        <button type="button" class="btn small" data-action="buy-mat" data-kind="${kind}" data-times="10" ${can(def.cost * 10)}>換 10 份</button>
      </span>
    </div>`
  }

  // 裝備：給誰、哪一格，會是那隻的地圖最遠那一層的裝備
  const owner = vMascots().includes(ui.tradeWho) ? ui.tradeWho : S.active
  const slot = ui.tradeSlot || 'weapon'
  const g = sh.gearLevel[owner]
  const oreg = D.REGIONS[D.MASCOTS[owner].region]
  const tier = D.gearTier(D.MASCOTS[owner].region, g.layer)
  const gearName = slot === 'acc' ? oreg.accNames[tier] : D.MASCOTS[owner][slot].names[tier]
  const bagFull = S.bag.length >= D.BAG_SIZE
  const gearBtns = [1, 2, 3].map((r) => `<button type="button" class="btn small r${r} rbtn" data-action="buy-gear" data-rarity="${r}" ${bagFull ? 'disabled' : can(sh.gear[r])}>${rname(r)} ${sh.gear[r]} 點</button>`).join('')

  // 經驗：升下一級所需的一部分
  const ex = vMascots().includes(ui.tradeExpWho) ? ui.tradeExpWho : S.active
  const em = S.mascots[ex]
  const capped = !em.need
  const gain = Math.max(1, Math.round(em.need * sh.exp.part))

  setHTML(panel, `
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🔁</span>收藏點數 <b class="tr-points">${pts.toLocaleString()}</b> 點</h2>
      <div class="tr-row">
        <span>多的收藏品 <b>${ti.count.toLocaleString()}</b> 個，可以換 <b>${ti.points.toLocaleString()}</b> 點</span>
        <button type="button" class="btn small ${ti.count ? 'primary' : ''}" data-action="trade-in" ${ti.count && S.enabled ? '' : 'disabled'}>全部換成點數</button>
      </div>
      <p class="note">每種收藏品留 1 個在圖鑑，多的才會換。一個換幾點：${D.RARITIES.map((r) => `<span class="r${r.id} rtext">${esc(r.name)} ${sh.tradePoints[r.id]}</span>`).join('、')}（困難限定的算傳說）。</p>
    </section>
    <section class="card">
      <div class="card-head">
        <h2><span class="h-icon" aria-hidden="true">🧱</span>換材料</h2>
        <div class="seg">${vRegions().map((r) => `<button type="button" data-action="tradeRegion" data-value="${r}" class="${r === region ? 'on' : ''}">${esc(D.REGIONS[r].name)}</button>`).join('')}</div>
      </div>
      ${matRow('common')}
      ${matRow('rare')}
      <p class="note">別張地圖的稀有材料平常拿不太到，可以在這裡換。</p>
    </section>
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🎁</span>換裝備</h2>
      <div class="tr-form">
        ${who('tradeWho', owner)}
        <div class="seg">${[['weapon', '武器'], ['armor', '護身'], ['acc', '飾品']].map(([v, n]) => `<button type="button" data-action="tradeSlot" data-value="${v}" class="${slot === v ? 'on' : ''}">${n}</button>`).join('')}</div>
      </div>
      <p class="note">會拿到「${esc(gearName)}」：${slot === 'acc' ? `通用・${esc(oreg.series)}` : `${esc(mname(owner))}專屬`}，${esc(D.cycleName(g.cycle))}・第 ${g.layer + 1} 層的強度（Lv.${g.power}，${esc(oreg.name)}夥伴打到過最遠的那一層），副詞條隨機。</p>
      <div class="buttons">${gearBtns}</div>
      ${bagFull ? '<p class="note bad">背包滿了，先清一清再換。</p>' : ''}
    </section>
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">⬆️</span>換經驗</h2>
      <div class="tr-form">
        ${who('tradeExpWho', ex)}
        <span class="note">Lv.${em.level}${capped ? '（到上限了）' : `，${sh.exp.cost} 點換經驗 +${gain.toLocaleString()}（升下一級要的 ${Math.round(sh.exp.part * 100)}%）`}</span>
      </div>
      <div class="buttons"><button type="button" class="btn small" data-action="buy-exp" ${capped ? 'disabled' : can(sh.exp.cost)}>換經驗</button></div>
    </section>`)
}

// ---------------------------------------------------------------- 紀錄

const LOG_ICON = { level: '⬆️', dig: '⛏️', exped: '🧭', trade: '🔁', achieve: '🏆', treasure: '💎', battle: '⚔️', boss: '👑', gear: '🎁', salvage: '🧹', rebirth: '🌟', rest: '💤' }

function renderLog() {
  const rows = S.log.slice().reverse().map((e) => {
    const d = new Date(e.t)
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    const cls = Number.isInteger(e.rarity) ? `r${e.rarity} rtext` : ''
    const ref = e.ref && (D.ENEMIES[e.ref] || D.TREASURES[e.ref]) ? ` data-action="${D.ENEMIES[e.ref] ? 'foe' : 'entry'}" data-id="${esc(e.ref)}"` : ''
    return `<div class="log-row"><time>${time}</time><span>${LOG_ICON[e.kind] || '・'}</span><span class="${cls} ${ref ? 'ref' : ''}"${ref}>${esc(e.text)}</span></div>`
  }).join('')
  setHTML($('#panel-log'), `
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">📜</span>最近發生的事 <span class="note">底線的字點一下可以看小知識</span></h2>
      ${rows ? `<div class="log">${rows}</div>` : '<div class="empty">還沒有紀錄。冒險開始後，打了誰、探險帶回什麼都會記在這裡。</div>'}
    </section>`)
}

// ---------------------------------------------------------------- 測試（開發版才有）

/** 點一下就拿到東西、快轉時間，不用真的掛好幾個小時。打包後的 exe 沒有這一頁，主程序也不理這些指令。 */
function renderDev() {
  if (!S.dev) return
  const btn = (cmd, label, cls = '') => `<button type="button" class="btn small ${cls}" data-action="dev" data-cmd="${cmd}">${label}</button>`
  const rar = (prefix, suffix = '') => D.RARITIES.map((r) => btn(`${prefix}-${r.id}${suffix}`, r.name, `r${r.id} rbtn`)).join('')
  setHTML($('#panel-dev'), `
    <section class="card">
      <h2><span class="h-icon" aria-hidden="true">🧪</span>測試 <span class="note">開發版（npm start）才有這一頁；存檔是另外的 rpg-dev.json，不會動到正式版</span></h2>
    </section>
    <div class="cols">
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">🧭</span>探險與挖寶</h2>
        <div class="buttons">${btn('exped', '探險的全部馬上回來')}${btn('dispatch', '閒著的全部去 8 小時')}</div>
        <div class="buttons">${btn('dig', `在${esc(mname(S.active))}這一層${esc(D.REGIONS[S.region].verb)}一次`)}${btn('mats', '每種材料 +100')}</div>
        <div class="dev-row"><span class="note">一定挖到收藏品</span><div class="buttons">${rar('treasure')}${btn('treasure-hard', '困難限定', 'r3 rbtn')}</div></div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">🎁</span>掉裝備</h2>
        <div class="dev-row"><span class="note">${esc(mname(S.active))}專屬</span><div class="buttons">${rar('gear', '-excl')}</div></div>
        <div class="dev-row"><span class="note">通用飾品</span><div class="buttons">${rar('gear', '-acc')}</div></div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">⬆️</span>等級與時間</h2>
        <div class="buttons">
          ${btn('level', '升一級')}${btn('cap', `直接 Lv.${D.LEVEL_CAP}（測轉生）`)}${btn('unlock', '這張地圖每一層都打開')}${btn('book', '圖鑑每層收一半')}
          ${btn('min10', '快轉 10 分鐘')}${btn('hour', '快轉 1 小時')}
        </div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">⚔️</span>戰鬥</h2>
        <div class="buttons">
          ${btn('battle', '馬上遇到敵人')}${btn('boss', '讓頭目出現')}${btn('heal', '體力補滿、不用休息')}
        </div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">✨</span>桌面提示</h2>
        <div class="buttons">${btn('fx', '升級、寶箱、轉生')}${btn('nap', '打盹 15 秒')}</div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">🗑️</span>存檔</h2>
        <div class="buttons">${btn('reset', '開發版存檔從頭開始', 'danger')}</div>
      </section>
    </div>`)
}

// ---------------------------------------------------------------- 小視窗

function findItem(id) {
  for (const list of [S.bag, S.pending]) {
    const it = list.find((x) => x.id === id)
    if (it) return { it, where: list === S.bag ? 'bag' : 'pending' }
  }
  for (const mid of D.MASCOT_ORDER) {
    for (const slot of ['weapon', 'armor', 'acc1', 'acc2']) {
      const it = S.mascots[mid].equip[slot]
      if (it && it.id === id) return { it, where: 'equip', mascot: mid, slot }
    }
  }
  return null
}

function costText(it) {
  if (!it.cost) return '已經強化到 +10'
  const mats = D.REGIONS[it.region].materials
  const have = (id) => S.materials[id] || 0
  const parts = [`${mats.common.name} ${it.cost.common}（有 ${have(mats.common.id)}）`]
  if (it.cost.rare) parts.push(`${mats.rare.name} ${it.cost.rare}（有 ${have(mats.rare.id)}）`)
  return parts.join('、')
}

function canEnhance(it) {
  if (!it.cost) return false
  const mats = D.REGIONS[it.region].materials
  return (S.materials[mats.common.id] || 0) >= it.cost.common && (S.materials[mats.rare.id] || 0) >= it.cost.rare
}

/** 跟現在這隻穿著的比較：專屬裝備比同一格，飾品比兩格裡比較弱的那個。 */
function compareText(it) {
  const eq = me().equip
  let worn = null
  if (it.kind === 'acc') worn = !eq.acc1 || !eq.acc2 ? null : eq.acc1.score <= eq.acc2.score ? eq.acc1 : eq.acc2
  else if (it.owner === S.active) worn = eq[it.kind]
  else return ''
  if (!worn) return '<p class="compare">那一格現在空著。</p>'
  if (worn.id === it.id) return ''
  const diff = it.score / worn.score - 1
  const cls = diff >= 0 ? 'up' : 'down'
  return `<p class="compare">跟穿著的「${esc(itemName(worn))}」比：<span class="${cls}">${diff >= 0 ? '強' : '弱'} ${Math.abs(Math.round(diff * 100))}%</span></p>`
}

function itemModal(id) {
  const f = findItem(id)
  if (!f) return closeModal()
  const it = f.it
  const mine = it.kind === 'acc' || it.owner === S.active
  let buttons = ''
  if (f.where === 'equip') {
    buttons += `<button type="button" class="btn" data-action="unequip" data-slot="${f.slot}" ${f.mascot === S.active ? '' : 'disabled'}>卸下</button>`
  } else if (mine) {
    if (it.kind === 'acc') {
      buttons += `<button type="button" class="btn primary" data-action="equip" data-id="${it.id}" data-slot="acc1">穿在飾品 1</button>`
      buttons += `<button type="button" class="btn primary" data-action="equip" data-id="${it.id}" data-slot="acc2">穿在飾品 2</button>`
    } else {
      buttons += `<button type="button" class="btn primary" data-action="equip" data-id="${it.id}">穿上</button>`
    }
  }
  buttons += `<button type="button" class="btn" data-action="enhance" data-id="${it.id}" ${canEnhance(it) ? '' : 'disabled'}>強化 +${Math.min(10, it.plus + 1)}</button>`
  buttons += `<button type="button" class="btn" data-action="lock" data-id="${it.id}" data-value="${it.locked ? '0' : '1'}">${it.locked ? '🔓 解鎖' : '🔒 上鎖'}</button>`
  if (f.where === 'pending') buttons += `<button type="button" class="btn" data-action="take" data-id="${it.id}">放回背包</button>`
  if (f.where !== 'equip') buttons += `<button type="button" class="btn danger" data-action="salvage-one" data-id="${it.id}" ${it.locked ? 'disabled' : ''}>分解</button>`
  const mats = D.REGIONS[it.region].materials
  const y = it.yield
  return `
    <div class="modal-head r${it.rarity}">
      ${img(gearIcon(it, 64), 64)}
      <div>
        <h3>${esc(itemName(it))}</h3>
        <div><span class="rtext">${rname(it.rarity)}</span>・${esc(itemOwnerText(it))}</div>
        <div class="note">${esc(D.REGIONS[it.region].name)}・${esc(D.cycleName(it.cycle))}第 ${it.layer + 1} 層掉的（Lv.${it.power}）</div>
      </div>
    </div>
    <div class="stat-list">
      ${it.stats.map((s) => `<div class="${s.main ? 'main' : ''}"><span>${s.main ? '主要' : s.sig ? '專屬' : '詞條'}</span><span>${esc(statText(s.stat, s.value))}</span></div>`).join('')}
    </div>
    ${f.where === 'equip' ? `<p class="note">穿在${esc(mname(f.mascot))}身上</p>` : mine ? compareText(it) : `<p class="note">這是${esc(mname(it.owner))}的專屬裝備，要換成牠才能穿。</p>`}
    <p class="note">強化需要：${esc(costText(it))}</p>
    ${f.where !== 'equip' ? `<p class="note">分解可以換到：${esc(mats.common.name)} ×${y.common}${y.rare ? `、${esc(mats.rare.name)} ×${y.rare}` : ''}</p>` : ''}
    <div class="buttons">${buttons}<button type="button" class="btn" data-action="close-modal">關閉</button></div>`
}

function factModal(kind, id) {
  if (kind === 'foe') {
    const e = D.ENEMIES[id]
    return `
      <div class="modal-head">${img(enemyIcon(id, 64), 64)}<div><h3>${e.boss ? '👑 ' : ''}${esc(e.name)}</h3><div class="note">${esc(D.REGIONS[e.region].name)}・第 ${e.layer + 1} 層「${esc(D.MAPS[e.region][e.layer].name)}」${e.boss ? '的頭目' : ''}</div></div></div>
      <div class="fact">${esc(e.fact)}</div>
      <div class="buttons"><button type="button" class="btn" data-action="close-modal">關閉</button></div>`
  }
  const tr = D.TREASURES[id]
  const n = S.collection[id] || 0
  if (!n) {
    return `
      <div class="modal-head r${tr.rarity}">${img(treasureIcon(id, 64, getComputedStyle(document.documentElement).getPropertyValue('--switch-off').trim() || '#999'), 64)}<div><h3>？？？</h3><div><span class="rtext">${tr.hard ? "困難限定（傳說）" : rname(tr.rarity)}</span>・${esc(D.REGIONS[tr.region].name)}第 ${tr.layer + 1} 層「${esc(D.MAPS[tr.region][tr.layer].name)}」</div></div></div>
      <p class="note">還沒${esc(D.REGIONS[tr.region].verb)}。派${esc(D.REGIONS[tr.region].mascots.map(mname).join('、'))}到這一層探險時有機會遇到${tr.hard ? '，而且要在困難以上的輪次（打穿普通 3 之後）' : ''}。</p>
      <div class="buttons"><button type="button" class="btn" data-action="close-modal">關閉</button></div>`
  }
  return `
    <div class="modal-head r${tr.rarity}">${img(treasureIcon(id, 64), 64)}<div><h3>${esc(tr.name)}</h3><div><span class="rtext">${tr.hard ? "困難限定（傳說）" : rname(tr.rarity)}</span>・${esc(D.REGIONS[tr.region].name)}第 ${tr.layer + 1} 層「${esc(D.MAPS[tr.region][tr.layer].name)}」</div><div class="note">已經${esc(D.REGIONS[tr.region].verb)} ${n} 個</div></div></div>
    <div class="fact">${esc(tr.fact)}</div>
    <div class="buttons"><button type="button" class="btn" data-action="close-modal">關閉</button></div>`
}

async function cleanupModal() {
  const c = ui.cleanup
  const res = await api.act('salvageCandidates', { maxRarity: c.maxRarity, weaker: c.weaker, otherRegion: c.otherRegion })
  const ids = (res && res.ids) || []
  const total = (res && res.total) || {}
  const names = {}
  for (const r of D.REGION_ORDER) for (const k of ['common', 'rare']) names[D.REGIONS[r].materials[k].id] = D.REGIONS[r].materials[k].name
  const gain = Object.entries(total).map(([k, v]) => `${names[k]} ×${v}`).join('、') || '—'
  const items = ids.map((id) => findItem(id)).filter(Boolean).map((f) => f.it)
  return `
    <h3>🧹 清理包包</h3>
    <div class="row"><span class="row-label">稀有度</span>
      <select class="small" data-action="cu-rarity">${D.RARITIES.map((r) => `<option value="${r.id}" ${c.maxRarity === r.id ? 'selected' : ''}>${r.name}${r.id ? '以下' : ''}</option>`).join('')}</select>
    </div>
    <label class="check"><input type="checkbox" data-action="cu-weaker" ${c.weaker ? 'checked' : ''} /><span><strong>只選比現在穿的弱的</strong><small>專屬裝備跟那隻穿的比，飾品跟${esc(mname(S.active))}比較弱的那個飾品比</small></span></label>
    <label class="check"><input type="checkbox" data-action="cu-other" ${c.otherRegion ? 'checked' : ''} /><span><strong>只選不是${esc(D.REGIONS[S.region].name)}掉的</strong><small>別張地圖掉的裝備</small></span></label>
    <p class="note">穿著中和上鎖的不會被選到。</p>
    <div class="fact">會分解 <b>${items.length}</b> 件，換到：${esc(gain)}</div>
    ${items.length ? `<div class="grid">${items.slice(0, 40).map(tileHTML).join('')}</div>${items.length > 40 ? `<p class="note">……還有 ${items.length - 40} 件</p>` : ''}` : ''}
    <div class="buttons">
      <button type="button" class="btn danger" data-action="cleanup-run" data-ids="${ids.join(',')}" ${items.length ? '' : 'disabled'}>確認分解</button>
      <button type="button" class="btn" data-action="close-modal">取消</button>
    </div>`
}

function rebirthModal() {
  const reg = D.REGIONS[S.region]
  return `
    <h3>🌟 轉生</h3>
    <div class="fact">${esc(mname(S.active))}會回到 Lv.1。裝備、背包、材料、圖鑑、地圖打到哪裡都會保留。<br>每轉一次：攻擊、防禦、體力、速度 +${S.rebirth.stat}%，經驗多 ${Math.round(S.rebirth.expStep * 100)}%（最多算 ${S.rebirth.expMax} 轉），還有 ${S.rebirth.talents} 點${esc(reg.name)}天賦可以點。</div>
    <p class="note">等級變低了，會先回到第 1 層冒險，之後可以自己選更深的層。</p>
    <div class="buttons">
      <button type="button" class="btn primary" data-action="rebirth-run">轉生！</button>
      <button type="button" class="btn" data-action="close-modal">再想想</button>
    </div>`
}

function pointResetModal() {
  const ai = me().apInfo
  const enough = S.points >= ai.resetCost
  return `
    <h3>🎯 重新設定能力值</h3>
    <div class="fact">${esc(mname(S.active))}現在 Lv.${me().level}，重新設定要花 <b>${ai.resetCost}</b> 點收藏點數（等級 × 10）。你有 ${S.points.toLocaleString()} 點。</div>
    <p class="note">收藏點數在「兌換」分頁用多的收藏品換。重新設定之後，加點一樣不能減，要再改就要再花點數。</p>
    ${enough ? '' : '<p class="note bad">收藏點數不夠。</p>'}
    <div class="buttons">
      <button type="button" class="btn primary" data-action="pt-reset" data-mode="clear" ${enough ? '' : 'disabled'}>全部退回，自己重新加</button>
      <button type="button" class="btn" data-action="pt-reset" data-mode="default" ${enough ? '' : 'disabled'} title="照${esc(mname(S.active))}原本的成長方向加好">恢復原本的加法</button>
      <button type="button" class="btn" data-action="close-modal">算了</button>
    </div>`
}

async function renderModal() {
  const back = $('#modal-back')
  if (!ui.modal) {
    back.hidden = true
    return
  }
  let html = ''
  const md = ui.modal
  if (md.kind === 'item') html = itemModal(md.id)
  else if (md.kind === 'foe' || md.kind === 'entry') html = factModal(md.kind, md.id)
  else if (md.kind === 'cleanup') html = await cleanupModal()
  else if (md.kind === 'rebirth') html = rebirthModal()
  else if (md.kind === 'pt-reset') html = pointResetModal()
  if (!ui.modal) return
  setHTML($('#modal'), html || '')
  back.hidden = false
}

function openModal(m) {
  ui.modal = m
  $('#modal')._html = null
  renderModal()
}

function closeModal() {
  ui.modal = null
  renderModal()
  return ''
}

$('#modal-back').addEventListener('click', (e) => {
  if (e.target.id === 'modal-back') closeModal()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.modal) closeModal()
})

// ---------------------------------------------------------------- 事件

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]')
  if (!el || el.disabled || el.tagName === 'SELECT' || el.type === 'checkbox') return
  const a = el.dataset.action
  const id = Number(el.dataset.id)
  switch (a) {
    case 'open-settings': api.openSettings(); break
    case 'hero-pic': {
      const u = unseen()
      if (u.gear) showTab('bag')
      else if (u.book) showTab('book')
      else showTab('char')
      break
    }
    case 'item': openModal({ kind: 'item', id }); break
    case 'slot': ui.bagGroup = el.dataset.slot.startsWith('acc') ? 'acc' : 'excl'; ui.bagWho = ui.bagGroup === 'excl' ? S.active : ''; showTab('bag'); break
    case 'equip': await act('equip', id, el.dataset.slot); closeModal(); break
    case 'unequip': await act('unequip', el.dataset.slot); closeModal(); break
    case 'autoEquip': {
      const res = await act('autoEquip')
      toast(res && res.changed ? `換上了 ${res.changed} 件更強的裝備` : '身上穿的已經是最強的了')
      break
    }
    case 'enhance': await act('enhance', id); renderModal(); break
    case 'lock': await act('lock', id, el.dataset.value === '1'); renderModal(); break
    case 'take': await act('takePending', id); closeModal(); break
    case 'salvage-one': await act('salvage', [id]); closeModal(); break
    case 'talent': await act('setTalent', el.dataset.id, Number(el.dataset.delta)); break
    case 'pt': {
      // 先記著，按「確定」才真的加
      const k = el.dataset.stat
      const room = me().apInfo.free - Object.values(ui.apAdd).reduce((a, b) => a + b, 0)
      const n = Math.min(Number(el.dataset.delta) || 0, room)
      if (n > 0) ui.apAdd[k] = (ui.apAdd[k] || 0) + n
      renderChar()
      break
    }
    case 'ap-cancel': ui.apAdd = {}; ui.apPreview = null; renderChar(); break
    case 'ap-ok': {
      const res = await act('addAp', { ...ui.apAdd })
      if (res && res.ok) {
        ui.apAdd = {}
        ui.apPreview = null
        renderChar()
        toast('能力值加好了')
      }
      break
    }
    case 'pt-reset-open': openModal({ kind: 'pt-reset' }); break
    case 'switch-mascot': {
      const fid = el.dataset.id
      if (!fid || fid === S.active) break
      const wasOut = S.mascots[fid] && S.mascots[fid].exped
      const res = await api.setMascot(fid)
      if (res && res.state) apply(res.state)
      if (res && res.ok) toast(`換成${mname(fid)}了${wasOut ? '（探險提早回來）' : ''}`)
      else if (res && res.reason) toast(res.reason)
      break
    }
    case 'pt-reset': {
      const res = await act('resetAp', el.dataset.mode)
      if (res && res.ok) {
        ui.apAdd = {}
        closeModal()
        toast(el.dataset.mode === 'default' ? '恢復成原本的加法了' : '點數都退回來了，在能力值那邊重新加')
      }
      break
    }
    case 'rebirth': openModal({ kind: 'rebirth' }); break
    case 'rebirth-run': await act('rebirth'); closeModal(); break
    case 'cycle': await act('selectLayer', Number(el.dataset.cycle), 0); break
    case 'layer': await act('selectLayer', me().prog.cycle, Number(el.dataset.layer)); break
    case 'boss': {
      // 通常主程序送來的那場（onBattle）已經開始播了；沒播到的話這裡補播
      const res = await act('challengeBoss')
      const b = res && res.ok && res.state && res.state.lastBattle
      const cur = enc ? enc.b : play ? play.b : null
      if (b && !(cur && cur.t === b.t)) playNew(b)
      break
    }
    // 新的一場還沒播完（結果還壓著）就不理，免得先爆雷
    case 'replay': if (!hold && S.lastBattle && !enc) startEncounter(S.lastBattle); break
    case 'fxMin': await act('setSetting', 'fxMin', el.dataset.value); break
    case 'foe': openModal({ kind: 'foe', id: el.dataset.id }); break
    case 'entry': openModal({ kind: 'entry', id: el.dataset.id }); break
    case 'bagGroup': ui.bagGroup = el.dataset.value; ui.bagWho = ''; renderBag(); break
    case 'bookRegion': ui.bookRegion = el.dataset.value; renderBook(); break
    case 'sort-now': await act('sortBag', S.settings.sortKey); break
    case 'cleanup': openModal({ kind: 'cleanup' }); break
    case 'cleanup-run': {
      const ids = (el.dataset.ids || '').split(',').map(Number).filter(Boolean)
      if (ids.length) await act('salvage', ids)
      closeModal()
      break
    }
    case 'close-modal': closeModal(); break
    case 'tab-exped': showTab('exped'); break
    case 'tab-ach': showTab('ach'); break
    case 'exped-hours': expedChoice(el.dataset.mascot).hours = Number(el.dataset.hours); renderExped(); break
    case 'exped-go': {
      const mid = el.dataset.mascot
      const c = expedChoice(mid)
      const [cy, ly] = c.dest === 'follow' ? [null, null] : c.dest.split('-').map(Number)
      await act('startExpedition', mid, c.hours, cy, ly)
      break
    }
    case 'exped-recall': await act('recallExpedition', el.dataset.mascot); break
    case 'exped-all': {
      // 每隻照自己在畫面上選的出發；沒動過的就照上一趟
      let n = 0
      for (const mid of vMascots()) {
        if (mid === S.active || S.mascots[mid].exped) continue
        const c = expedChoice(mid)
        const [cy, ly] = c.dest === 'follow' ? [null, null] : c.dest.split('-').map(Number)
        const res = await act('startExpedition', mid, c.hours, cy, ly)
        if (res && res.ok) n++
      }
      if (n) toast(`${n} 隻夥伴出發去探險了`)
      break
    }
    case 'trade-in': {
      const res = await act('tradeIn')
      if (res && res.ok) toast(`${res.count} 個收藏品換成 ${res.points} 點`)
      break
    }
    case 'tradeRegion': ui.tradeRegion = el.dataset.value; renderTrade(); break
    case 'tradeSlot': ui.tradeSlot = el.dataset.value; renderTrade(); break
    case 'buy-mat': {
      const region = vRegions().includes(ui.tradeRegion) ? ui.tradeRegion : S.region
      const res = await act('buyMaterial', region, el.dataset.kind, Number(el.dataset.times))
      if (res && res.ok) {
        const mt = D.REGIONS[region].materials[el.dataset.kind]
        toast(`換到 ${mt.name} ×${S.shop.mats[el.dataset.kind].qty * Number(el.dataset.times)}`)
      }
      break
    }
    case 'buy-gear': {
      const owner = vMascots().includes(ui.tradeWho) ? ui.tradeWho : S.active
      const res = await act('buyGear', owner, ui.tradeSlot || 'weapon', Number(el.dataset.rarity))
      const f = res && res.ok && findItem(res.item)
      if (f) openModal({ kind: 'item', id: f.it.id })
      break
    }
    case 'buy-exp': {
      const id = vMascots().includes(ui.tradeExpWho) ? ui.tradeExpWho : S.active
      const res = await act('buyExp', id)
      if (res && res.ok) toast(`${mname(id)}經驗增加了`)
      break
    }
    case 'dev': {
      const cmd = el.dataset.cmd
      if (cmd === 'reset' && !confirm('開發版的冒險存檔要從頭開始嗎？（正式版的存檔不受影響）')) break
      api.dev(cmd)
      if (cmd === 'battle') showTab('map')
      break
    }
  }
})

document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-action]')
  if (!el) return
  const a = el.dataset.action
  if (a === 'autoBoss') await act('setSetting', 'autoBoss', el.checked)
  else if (a === 'keepSorted') await act('setSetting', 'keepSorted', el.checked)
  else if (a === 'autoExped') await act('setSetting', 'autoExped', el.checked)
  else if (a === 'exped-dest') { expedChoice(el.dataset.mascot).dest = el.value; el.blur(); renderExped() }
  else if (a === 'tradeWho' || a === 'tradeExpWho') { ui[a] = el.value; el.blur(); renderTrade() }
  else if (a === 'title') { el.blur(); await act('setSetting', 'title', el.value) }
  else if (a === 'autoSalvage') await act('setSetting', 'autoSalvage', el.value)
  else if (a === 'sort') await act('sortBag', el.value)
  else if (a === 'bagWho') { ui.bagWho = el.value; renderBag() }
  else if (a === 'cu-rarity') { ui.cleanup.maxRarity = Number(el.value); renderModal() }
  else if (a === 'cu-weaker') { ui.cleanup.weaker = el.checked; renderModal() }
  else if (a === 'cu-other') { ui.cleanup.otherRegion = el.checked; renderModal() }
})

// ---------------------------------------------------------------- 分頁

const TAB_KEY = 'adventure-tab'

function showTab(id) {
  if (!$(`[data-tab="${id}"]`)) id = 'char'
  tab = id
  for (const b of $$('[data-tab]')) {
    const on = b.dataset.tab === id
    b.classList.toggle('on', on)
    b.setAttribute('aria-selected', String(on))
  }
  for (const p of $$('[data-panel]')) p.hidden = p.dataset.panel !== id
  try { localStorage.setItem(TAB_KEY, id) } catch (_) { /* 存不了就算了 */ }
  if (id === 'bag' && S && (S.bag.some((x) => x.isNew) || S.bagAlert)) act('markSeen', 'bag')
  if (id === 'book' && S) {
    bookNew = new Set(S.newTreasures || [])
    // 有新的收藏品就直接翻到那張地圖
    const first = [...bookNew][0]
    if (first && D.TREASURES[first]) ui.bookRegion = D.TREASURES[first].region
    if (bookNew.size) act('markSeen', 'book')
  }
  renderTab()
}

for (const b of $$('[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab))

function renderTab() {
  if (!S) return
  if (tab === 'char') renderChar()
  else if (tab === 'map') renderMap()
  else if (tab === 'exped') renderExped()
  else if (tab === 'bag') renderBag()
  else if (tab === 'book') renderBook()
  else if (tab === 'trade') renderTrade()
  else if (tab === 'ach') renderAch()
  else if (tab === 'log') renderLog()
  else if (tab === 'dev') renderDev()
}

/** at：這份狀態是什麼時候收到的（壓著再放出來的，倒數要從收到的時候算）。 */
function apply(state, at = performance.now()) {
  if (hold) {
    hold.latest = state
    hold.at = at
    return
  }
  S = state
  stateAt = at
  // 正在看圖鑑的時候挖到新的：直接標「新」、算看過了
  if (tab === 'book' && S.newTreasures && S.newTreasures.length) {
    for (const id of S.newTreasures) bookNew.add(id)
    S.newTreasures = []
    act('markSeen', 'book')
  }
  renderHero()
  renderTab()
  if (ui.modal && ui.modal.kind === 'item') renderModal()
}

// ---------------------------------------------------------------- 明亮／黑暗

const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

function applyTheme() {
  let t = 'system'
  try { t = localStorage.getItem('settings-theme') || 'system' } catch (_) { /* 跟著 Windows */ }
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
  else delete document.documentElement.dataset.theme
  const actual = t === 'system' ? (systemDark.matches ? 'dark' : 'light') : t
  api.setTitleBarTheme(actual)
  for (const p of ['#panel-book', '#modal']) { const el = $(p); if (el) el._html = null }
  if (S) renderTab()
}

systemDark.addEventListener('change', applyTheme)
// 在設定視窗切換明亮／黑暗時，這邊跟著換
window.addEventListener('storage', (e) => { if (e.key === 'settings-theme') applyTheme() })
window.addEventListener('blur', () => document.body.classList.add('inactive'))
window.addEventListener('focus', () => document.body.classList.remove('inactive'))
applyTheme()

// ---------------------------------------------------------------- 開始

api.onState((s) => apply(s))
api.onGot(showGot)
// 倒數每秒跑一次（內容沒變的話 setHTML 不會動 DOM）
setInterval(() => {
  // 視窗縮小時 requestAnimationFrame 不跑：戰鬥在這裡繼續往下打
  runBattle(performance.now())
  checkHold()
  if (!S || document.hidden) return
  renderHero()
  if (tab === 'map') renderStageText()
  if (tab === 'exped') renderExped()
}, 1000)
api.onBattle((b) => {
  // 新的一場：冒險分頁開著的話馬上播（結果先壓著）；頭目戰就算上一場還在播也直接換
  if (tab !== 'map' || document.hidden || !S) return
  if ((!enc && (!play || play.end > 0)) || b.enemy.boss) playNew(b)
})
// 造型包的圖載入好了：重畫上面的頭和目前的分頁（setHTML 內容沒變就不會動）
let skinRedrawTimer = null
function skinReady() {
  if (skinRedrawTimer) return
  skinRedrawTimer = setTimeout(() => {
    skinRedrawTimer = null
    if (!S) return
    renderHero()
    renderTab()
    if (ui.modal) renderModal()
  }, 60)
}

Promise.all([api.packs ? api.packs().catch(() => []) : [], api.get()]).then(([packs, s]) => {
  // 造型包的內容加進清單（跟主程序一樣，見 rpg-data.js 的 addPack）
  for (const p of packs || []) D.addPack(p)
  SkinArt.setPacks(packs || [], api.skinSheet, skinReady)
  apply(s)
  let saved = 'char'
  try { saved = localStorage.getItem(TAB_KEY) || 'char' } catch (_) { /* 從第一頁開始 */ }
  showTab(saved)
})
requestAnimationFrame(frame)
