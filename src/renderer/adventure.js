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
  bagGroup: 'all',           // 'all' 全部 | 'excl' 專屬 | 'acc' 通用
  bagWho: '',                // 專屬：哪一隻；通用：哪張地圖
  bookRegion: null,          // 圖鑑看哪張地圖（沒選就是現在這隻的地圖）
  modal: null,               // 開著的小視窗：{ kind, id, ... }
  cleanup: { maxRarity: 0, weaker: false, otherRegion: false },
}

const $ = (sel) => document.querySelector(sel)
const $$ = (sel) => Array.from(document.querySelectorAll(sel))

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

/**
 * 內容一樣就不重設，避免畫面一直重畫。
 * CSP 不准 HTML 裡寫 style="…"，進度條的寬度寫在 data-w（百分比），放進去之後再用 JS 設。
 */
function setHTML(el, html) {
  if (el._html === html) return
  el._html = html
  el.innerHTML = html
  for (const b of el.querySelectorAll('[data-w]')) b.style.width = `${Math.max(0, Math.min(100, Number(b.dataset.w) || 0))}%`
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
const enemyIcon = (id, size) => Art.icon('enemy', D.ENEMIES[id].art, Math.round(size * dpr()))
const treasureIcon = (id, size, silhouette) => Art.icon('treasure', D.TREASURES[id].art, Math.round(size * dpr()), silhouette ? { silhouette } : {})
const gearIcon = (it, size) => Art.icon('gear', it, Math.round(size * dpr()))
const matIcon = (id, size) => Art.icon('material', id, Math.round(size * dpr()))

function img(url, size, alt = '') {
  return url ? `<img src="${url}" width="${size}" height="${size}" alt="${esc(alt)}" />` : ''
}

// ---------------------------------------------------------------- 動作

async function act(name, ...args) {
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

function renderHero() {
  const id = S.active
  const m = me()
  const reg = D.REGIONS[S.region]
  const p = m.prog
  const layer = D.MAPS[S.region][p.layer]
  const title = S.completed[S.region] === D.MAPS[S.region].length ? `<span class="chip good">🏅 ${reg.title}</span>` : ''
  const expPct = m.need ? (m.exp / m.need) * 100 : 100
  const hpPct = (m.hp / m.stats.maxHp) * 100
  const rest = left(m.restT)
  let state
  if (!S.enabled) state = '<span class="chip warn">冒險模式關著</span>'
  else if (rest > 0) state = `<span class="chip warn">💤 休息中 ${mmss(rest)}</span>`
  else state = '<span class="chip good">冒險中</span>'
  const mult = { idle: 1, active: 1.25, typing: 1.5, game: 1.5 }[S.activity] || 1

  const heroImg = $('#hero-img')
  const url = mascotThumb(id, 62)
  if (heroImg.getAttribute('src') !== url) heroImg.src = url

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
    ${S.enabled ? `<span class="chip" title="照現在的速度估的；你在打字、玩遊戲時會快一點">⛏️ ${esc(reg.verb)}下一個 ${mmss(left(S.digEta))}</span>` : ''}
    <span class="chip" title="經驗、挖寶的速度跟著你在做什麼">${esc(S.activityName || '')} ×${mult}${m.expBonus > 1 ? `・轉生 ×${m.expBonus.toFixed(2)}` : ''}</span>`)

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
  $('#tab-dev').hidden = !S.dev
}

// ---------------------------------------------------------------- 拿到東西的泡泡

const GOT_ICON = { material: '⛏️', treasure: '💎', gear: '🎁' }
const gotQueue = []
let gotBusy = false

/** 挖到、掉了東西：左上角的吉祥物跳一下，旁邊冒一個「拿到什麼」的泡泡。一次來很多個就排隊一個一個冒。 */
function showGot(g) {
  if (!g || !g.text) return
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
    S.resonance[S.region] ? `<span class="note good">🔗 ${reg.name}共鳴：${D.STATS[reg.resonance].name} +${S.resonance[S.region]}%</span>` : '',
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

  const friends = D.MASCOT_ORDER.map((fid) => {
    const f = S.mascots[fid]
    return `<div class="mini ${fid === id ? 'on' : ''}" title="${esc(D.REGIONS[D.MASCOTS[fid].region].name)}">
      ${img(mascotThumb(fid, 38), 38)}
      <span>${esc(mname(fid))}</span>
      <span class="lvl">Lv.${f.level}${f.rebirths ? ` ★${f.rebirths}` : ''}</span>
    </div>`
  }).join('')
  const resonance = D.REGION_ORDER.map((r) => `${D.REGIONS[r].name}共鳴 +${S.resonance[r]}%`).join('・')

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
        <h2><span class="h-icon" aria-hidden="true">📊</span>數值 <span class="note">${esc(D.MASCOTS[id].trait)}</span></h2>
        <div class="stat-grid">
          ${STAT_ORDER.map(([k, n, f]) => `<div class="stat"><span>${n}</span><b>${f(st[k])}</b></div>`).join('')}
        </div>
        ${notes.join('')}
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">🌟</span>轉生與天賦</h2>
        <div class="row">
          <span>轉生 <b>${m.rebirths}</b> / ${D.MAX_REBIRTH} 次${m.expBonus > 1 ? `・經驗 ×${m.expBonus.toFixed(2)}` : ''}</span>
          <button type="button" class="btn ${canRebirth ? 'primary' : ''} small" data-action="rebirth" ${canRebirth ? '' : 'disabled'}>轉生</button>
        </div>
        <p class="note">${m.level >= D.LEVEL_CAP ? (m.rebirths >= D.MAX_REBIRTH ? '已經轉滿 10 次了！' : '到等級上限了，可以轉生：回到 Lv.1，裝備和進度都保留，多 3 點天賦。') : `到 Lv.${D.LEVEL_CAP} 就可以轉生，每轉一次多 3 點${esc(reg.name)}天賦。`}</p>
        <div class="row"><span class="note">天賦點數：剩 <b>${tp.free}</b>／共 ${tp.total}</span></div>
        <div class="talents">${talents}</div>
      </section>
    </div>
    <section class="card">
      <div class="card-head">
        <h2><span class="h-icon" aria-hidden="true">👫</span>夥伴 <span class="note">${resonance}</span></h2>
        <button type="button" class="btn small" data-action="open-settings">到設定換角色</button>
      </div>
      <div class="friends">${friends}</div>
    </section>`)
}

// ---------------------------------------------------------------- 冒險（地圖）

function levelRange(layer, cycle) {
  const [lo, hi] = D.LAYER_LEVELS[layer]
  return `Lv.${lo + cycle * 35}～${hi + cycle * 35}`
}

function renderMap() {
  const m = me()
  const p = m.prog
  const reg = D.REGIONS[S.region]
  const map = D.MAPS[S.region]
  const layer = map[p.layer]
  const atFrontier = p.cycle === p.maxCycle && p.layer === p.maxLayer

  const cycles = Array.from({ length: p.maxCycle + 1 }, (_, c) => `<button type="button" data-action="cycle" data-cycle="${c}" class="${c === p.cycle ? 'on' : ''}">${esc(D.cycleName(c))}</button>`).join('')
  const layers = map.map((L, i) => {
    const locked = p.cycle === p.maxCycle && i > p.maxLayer
    const cleared = p.cycle < p.maxCycle || i < p.maxLayer
    return `<button type="button" class="layer ${i === p.layer ? 'on' : ''}" data-action="layer" data-layer="${i}" ${locked ? 'disabled' : ''}>
      <b>${locked ? '🔒 ' : cleared ? '✅ ' : ''}第 ${i + 1} 層</b>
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
      <div class="layers">${layers}</div>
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
          <span class="row-label">挖到寶、掉裝備時</span>
          <div class="seg">
            <button type="button" data-action="fxMin" data-value="all" class="${S.settings.fxMin === 'all' ? 'on' : ''}">都冒</button>
            <button type="button" data-action="fxMin" data-value="rare" class="${S.settings.fxMin === 'rare' ? 'on' : ''}">稀有以上</button>
          </div>
        </div>
        <p class="note">升級時頭上冒星星、挖到東西冒寶箱；玩全螢幕遊戲、簡報的時候不會冒。打輸頭目時吉祥物會打個小盹（你在打字、玩遊戲就不睡）。</p>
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
  const verb = D.REGIONS[S.region].verb
  let wait
  if (!S.enabled) wait = '冒險模式關著'
  else if (m.restT > 0) wait = `💤 休息中，還要 ${mmss(left(m.restT))}`
  else if (S.nextEncounter !== null) wait = `⚔️ 下一隻敵人大約 ${mmss(left(S.nextEncounter))} 後出現`
  else wait = ''
  setHTML($('#stage-head'), `<b>${esc(D.MAPS[S.region][p.layer].name)}</b><span class="note">${wait}</span>`)
  setHTML($('#stage-foot'), `
    <span class="note" title="照現在的速度估的；你在打字、玩遊戲時會快一點，挖掘速度越高越快">${S.enabled ? `⛏️ 大約 ${mmss(left(S.digEta))} 後${esc(verb)}下一個東西（${esc(verb)}過 ${m.digs.toLocaleString()} 次）` : ''}</span>
    <button type="button" class="btn small" data-action="replay" ${S.lastBattle ? '' : 'disabled'}>重播上一場</button>`)
}

// ---------------------------------------------------------------- 戰鬥畫面

/**
 * 很早期寶可夢那種戰鬥畫面：吉祥物在左、敵人在右，攻擊時往前衝一下再退回來，
 * 被打到閃一下、跳出傷害數字，上面兩條血條。沒在打的時候吉祥物在原地晃。
 */
const stage = $('#stage')
const sc = stage.getContext('2d')
const W = 720
const H = 210
let play = null // 正在播的戰鬥：{ b, i, t, hpA, hpB, fx: [], done }
const imgCache = new Map()

function image(url) {
  if (!url) return null
  let im = imgCache.get(url)
  if (!im) {
    im = new Image()
    im.src = url
    imgCache.set(url, im)
  }
  return im.complete ? im : null
}

const BG = {
  sky: ['#bfe6ff', '#eaf6ff', '#a8d890'],
  land: ['#f6e2b8', '#fff3dc', '#b89a6a'],
  water: ['#8fd0ec', '#d8f2fb', '#5aa0c8'],
}

function startBattle(b) {
  if (!b || !D.ENEMIES[b.enemy.id]) return
  play = { b, i: -1, t: 0, hpA: b.me.hp, hpB: b.enemy.maxHp, fx: [], end: 0, lunge: null }
}

const TURN = 0.75 // 一下多久（秒）

function stepBattle(dt) {
  if (!play) return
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
    if (play.end > 3.2) play = null
  }
}

function drawStage(now) {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark'
  const region = S ? S.region : 'sky'
  const [top, mid, ground] = BG[region]
  const g = sc.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, top)
  g.addColorStop(1, mid)
  sc.fillStyle = g
  sc.fillRect(0, 0, W, H)
  if (dark) {
    sc.fillStyle = 'rgba(20,16,40,0.35)'
    sc.fillRect(0, 0, W, H)
  }
  // 地面：兩邊各一塊站的台子
  sc.fillStyle = ground
  for (const x of [160, 560]) {
    sc.beginPath()
    sc.ellipse(x, 176, 110, 20, 0, 0, Math.PI * 2)
    sc.fill()
  }
  if (!S) return

  const m = me()
  const t = now / 1000
  const lungeK = play && play.lunge ? Math.sin(Math.min(1, play.t / (TURN * 0.6)) * Math.PI) : 0
  const hitBy = play && play.i >= 0 ? play.b.turns[play.i] : null
  const shake = (who) => (hitBy && !hitBy.miss && hitBy.who !== who && play.t < 0.3 ? Math.sin(play.t * 80) * 4 : 0)

  // 吉祥物
  const mx = 160 + (play && play.lunge === 'a' ? lungeK * 60 : 0) + shake('a')
  const bob = play ? 0 : Math.sin(t * 2.2) * 3
  const resting = m.restT > 0 && !play
  const mim = image(mascotThumb(S.active, 120))
  if (mim) {
    sc.save()
    if (play && play.done === 'lose') sc.globalAlpha = 0.6
    sc.drawImage(mim, mx - 60, 172 - 120 + bob + (resting ? 10 : 0), 120, 120)
    sc.restore()
  }
  if (resting) {
    sc.fillStyle = '#5a5480'
    sc.font = 'bold 20px "Segoe UI", sans-serif'
    sc.fillText('Z', 214, 92 + Math.sin(t * 2) * 4)
    sc.font = 'bold 14px "Segoe UI", sans-serif'
    sc.fillText('z', 232, 76 + Math.sin(t * 2 + 1) * 4)
  }

  if (play) {
    const b = play.b
    const ex = 560 - (play.lunge === 'b' ? lungeK * 60 : 0) + shake('b')
    const flash = hitBy && hitBy.who === 'a' && !hitBy.miss && play.t < 0.25
    sc.save()
    if (play.i === b.turns.length - 1 && b.result === 'win' && play.end > 0) sc.globalAlpha = Math.max(0, 1 - play.end * 1.5)
    if (flash) sc.globalAlpha *= 0.45
    sc.translate(ex - 60, 52)
    Art.draw(sc, 'enemy', D.ENEMIES[b.enemy.id].art, 120)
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
  } else {
    hpBar(24, 16, mname(S.active), m.hp, m.stats.maxHp, false)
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
function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min(0.1, (now - lastFrame) / 1000)
  if (tab !== 'map' || document.hidden) {
    lastFrame = now
    return
  }
  // 沒在打的時候一秒畫 15 格就夠
  if (!play && now - lastFrame < 66) return
  lastFrame = now
  stepBattle(dt)
  drawStage(now)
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
    whoOptions = `<select class="small" data-action="bagWho"><option value="">每一隻</option>${D.MASCOT_ORDER.map((id) => `<option value="${id}" ${ui.bagWho === id ? 'selected' : ''}>${esc(mname(id))}</option>`).join('')}</select>`
  } else if (ui.bagGroup === 'acc') {
    whoOptions = `<select class="small" data-action="bagWho"><option value="">每張地圖</option>${D.REGION_ORDER.map((r) => `<option value="${r}" ${ui.bagWho === r ? 'selected' : ''}>${esc(D.REGIONS[r].series)}（${esc(D.REGIONS[r].name)}）</option>`).join('')}</select>`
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
      <h2><span class="h-icon" aria-hidden="true">🧱</span>材料 <span class="note">挖寶、分解得到，拿來強化裝備</span></h2>
      <div class="mats">${mats}</div>
    </section>`)
}

// ---------------------------------------------------------------- 圖鑑

/** 打開圖鑑那一刻還沒看過的收藏品：這次看圖鑑的期間都標「新」，切走再回來才消失。 */
let bookNew = new Set()

function renderBook() {
  const region = ui.bookRegion || S.region
  const reg = D.REGIONS[region]
  const map = D.MAPS[region]
  const got = map.reduce((n, L) => n + L.treasures.filter((x) => S.collection[x.id] > 0).length, 0)
  const all = D.REGION_ORDER.reduce((n, r) => n + D.MAPS[r].reduce((k, L) => k + L.treasures.filter((x) => S.collection[x.id] > 0).length, 0), 0)
  const silhouette = getComputedStyle(document.documentElement).getPropertyValue('--switch-off').trim() || '#999'
  const rows = map.map((L, li) => {
    const done = L.treasures.every((x) => S.collection[x.id] > 0)
    return `<div class="book-layer">
      <div class="book-name">第 ${li + 1} 層<span>${esc(L.name)}</span>${done ? '<small class="done">✅ 集滿：幸運 +2%</small>' : `<small>${L.treasures.filter((x) => S.collection[x.id] > 0).length} / 4</small>`}</div>
      ${L.treasures.map((tr, r) => {
        const n = S.collection[tr.id] || 0
        return n
          ? `<button type="button" class="entry r${r}" data-action="entry" data-id="${tr.id}">${bookNew.has(tr.id) ? '<span class="new">新</span>' : ''}${img(treasureIcon(tr.id, 50), 50)}<span class="ename">${esc(tr.name)}</span><span class="rtext">${rname(r)}${n > 1 ? ` ×${n}` : ''}</span></button>`
          : `<button type="button" class="entry unknown r${r}" data-action="entry" data-id="${tr.id}">${img(treasureIcon(tr.id, 50, silhouette), 50)}<span class="ename">？？？</span><span class="rtext">${rname(r)}</span></button>`
      }).join('')}
    </div>`
  }).join('')
  setHTML($('#panel-book'), `
    <section class="card">
      <div class="toolbar">
        <div class="seg">${D.REGION_ORDER.map((r) => `<button type="button" data-action="bookRegion" data-value="${r}" class="${r === region ? 'on' : ''}">${esc(D.REGIONS[r].name)}</button>`).join('')}</div>
        <span class="note">這張地圖 <b>${got}</b> / 20・全部 <b>${all}</b> / 60</span>
      </div>
      ${got === 20 ? `<p class="note good">🏅 集滿了！得到稱號「${esc(reg.title)}」</p>` : `<p class="note">${esc(reg.name)}的收藏品只有${esc(reg.mascots.map(mname).join('、'))}挖得到。集滿一層，這張地圖的吉祥物幸運 +2%；集滿整張地圖有稱號。</p>`}
    </section>
    <section class="card">${rows}</section>`)
}

// ---------------------------------------------------------------- 紀錄

const LOG_ICON = { level: '⬆️', dig: '⛏️', treasure: '💎', battle: '⚔️', boss: '👑', gear: '🎁', salvage: '🧹', rebirth: '🌟', rest: '💤' }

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
      ${rows ? `<div class="log">${rows}</div>` : '<div class="empty">還沒有紀錄。冒險開始後，挖到什麼、打了誰都會記在這裡。</div>'}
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
        <h2><span class="h-icon" aria-hidden="true">⛏️</span>挖寶</h2>
        <div class="buttons">${btn('dig', `${esc(D.REGIONS[S.region].verb)}一次`)}${btn('mats', '每種材料 +100')}</div>
        <div class="dev-row"><span class="note">一定挖到收藏品</span><div class="buttons">${rar('treasure')}</div></div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">🎁</span>掉裝備</h2>
        <div class="dev-row"><span class="note">${esc(mname(S.active))}專屬</span><div class="buttons">${rar('gear', '-excl')}</div></div>
        <div class="dev-row"><span class="note">通用飾品</span><div class="buttons">${rar('gear', '-acc')}</div></div>
      </section>
      <section class="card">
        <h2><span class="h-icon" aria-hidden="true">⬆️</span>等級與時間</h2>
        <div class="buttons">
          ${btn('level', '升一級')}${btn('cap', `直接 Lv.${D.LEVEL_CAP}（測轉生）`)}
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
      <div class="modal-head r${tr.rarity}">${img(treasureIcon(id, 64, getComputedStyle(document.documentElement).getPropertyValue('--switch-off').trim() || '#999'), 64)}<div><h3>？？？</h3><div><span class="rtext">${rname(tr.rarity)}</span>・${esc(D.REGIONS[tr.region].name)}第 ${tr.layer + 1} 層「${esc(D.MAPS[tr.region][tr.layer].name)}」</div></div></div>
      <p class="note">還沒${esc(D.REGIONS[tr.region].verb)}。只有${esc(D.REGIONS[tr.region].mascots.map(mname).join('、'))}在這一層挖寶時有機會遇到。</p>
      <div class="buttons"><button type="button" class="btn" data-action="close-modal">關閉</button></div>`
  }
  return `
    <div class="modal-head r${tr.rarity}">${img(treasureIcon(id, 64), 64)}<div><h3>${esc(tr.name)}</h3><div><span class="rtext">${rname(tr.rarity)}</span>・${esc(D.REGIONS[tr.region].name)}第 ${tr.layer + 1} 層「${esc(D.MAPS[tr.region][tr.layer].name)}」</div><div class="note">已經${esc(D.REGIONS[tr.region].verb)} ${n} 個</div></div></div>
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
    <div class="fact">${esc(mname(S.active))}會回到 Lv.1。裝備、背包、材料、圖鑑、地圖打到哪裡都會保留。<br>轉生後經驗多 15%（最多算 5 轉），還有 3 點${esc(reg.name)}天賦可以點。</div>
    <p class="note">等級變低了，會先回到第 1 層冒險，之後可以自己選更深的層。</p>
    <div class="buttons">
      <button type="button" class="btn primary" data-action="rebirth-run">轉生！</button>
      <button type="button" class="btn" data-action="close-modal">再想想</button>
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
    case 'rebirth': openModal({ kind: 'rebirth' }); break
    case 'rebirth-run': await act('rebirth'); closeModal(); break
    case 'cycle': await act('selectLayer', Number(el.dataset.cycle), 0); break
    case 'layer': await act('selectLayer', me().prog.cycle, Number(el.dataset.layer)); break
    case 'boss': {
      const res = await act('challengeBoss')
      if (res && res.ok && S.lastBattle) startBattle(S.lastBattle)
      break
    }
    case 'replay': if (S.lastBattle) startBattle(S.lastBattle); break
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
  else if (tab === 'bag') renderBag()
  else if (tab === 'book') renderBook()
  else if (tab === 'log') renderLog()
  else if (tab === 'dev') renderDev()
}

function apply(state) {
  S = state
  stateAt = performance.now()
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

api.onState(apply)
api.onGot(showGot)
// 倒數每秒跑一次（內容沒變的話 setHTML 不會動 DOM）
setInterval(() => {
  if (!S || document.hidden) return
  renderHero()
  if (tab === 'map') renderStageText()
}, 1000)
api.onBattle((b) => {
  // 新的一場：冒險分頁開著的話馬上播
  if (tab === 'map' && !document.hidden && (!play || play.end > 0)) startBattle(b)
})
api.get().then((s) => {
  apply(s)
  let saved = 'char'
  try { saved = localStorage.getItem(TAB_KEY) || 'char' } catch (_) { /* 從第一頁開始 */ }
  showTab(saved)
})
requestAnimationFrame(frame)
