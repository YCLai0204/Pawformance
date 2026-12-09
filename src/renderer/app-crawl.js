'use strict'

/*
 * 桌面上的吉祥物（index.html）：爬行類（螃蟹、黑熊、穿山甲）：工具列上走、整個螢幕爬、到視窗上；攀爬型（黑熊）爬視窗側邊、吃食物
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 爬行類（螃蟹、黑熊）：整個螢幕爬

const CORNER_IN = 0.75     // 螢幕內側轉角的半徑（乘上螃蟹高度），轉過去時身體才不會跑出畫面
const CORNER_OUT = 6       // 視窗外側轉角的半徑（px，乘上 scale）
const MISSION_SPEED = 110  // 要去別的視窗時至少用這個速度爬（px/s，乘上 scale），低負載才不會爬半天
const CLIMB_GAP = 25       // 攀爬型貼在牆上時，身體中心離牆多遠（px，乘上 scale）

function crawlFree() {
  return mascotDef().engine === 'crawl' && roamFree()
}

/** 其他視窗的外框（視窗座標），排除最大化和不在這台螢幕上的。 */
function windowRects() {
  const list = []
  const dw = cur.right - cur.left
  const dh = cur.ground - cur.top
  for (const w of windowsScreen) {
    const l = w.x - winOrigin.x
    const t = w.y - winOrigin.y
    if (w.w >= dw - 8 && w.h >= dh - 8) continue
    const cx = l + w.w / 2
    const cy = t + w.h / 2
    if (cx < cur.left || cx > cur.right || cy < cur.top || cy > cur.ground) continue
    list.push({
      id: w.id,
      l: Math.max(l, cur.left),
      t: Math.max(t, cur.top),
      r: Math.min(l + w.w, cur.right),
      b: Math.min(t + w.h, cur.ground),
    })
  }
  return list
}

/**
 * (x, y) 這一點是不是被比 id 這個視窗更上層的視窗蓋住了。
 * windowsScreen 依 z-order 排（最上層在前），所以只看排在它前面的。
 */
function coveredAt(id, x, y) {
  const sx = x + winOrigin.x
  const sy = y + winOrigin.y
  const pad = 2
  for (const w of windowsScreen) {
    if (w.id === id) return false
    if (sx > w.x + pad && sx < w.x + w.w - pad && sy > w.y + pad && sy < w.y + w.h - pad) return true
  }
  return false
}

/** 可以落腳的上緣：工具列上緣，加上（有開的話）其他視窗沒被蓋住的頂端。 */
function crawlTops() {
  const tops = [{ kind: 'screen', id: 'screen', y: groundY(), x1: cur.left, x2: cur.right }]
  if (!config.perchWindows) return tops
  const ids = new Set(windowRects().map((w) => w.id))
  const minY = cur.top + headroom()
  for (const p of perchesScreen) {
    if (!ids.has(p.id)) continue
    const y = p.y - winOrigin.y
    const x1 = Math.max(p.x1 - winOrigin.x, cur.left)
    const x2 = Math.min(p.x2 - winOrigin.x, cur.right)
    if (y < minY || y > groundY() - 20 || x2 - x1 < halfW() * 2 + 10) continue
    tops.push({ kind: 'window', id: p.id, y, x1, x2 })
  }
  return tops
}

/** 螃蟹貼著的那一圈：螢幕的話貼內側，視窗的話貼外側。視窗不見了回傳 null。 */
function loopShape(loop) {
  if (loop.kind === 'screen') {
    return { rect: { l: cur.left, t: cur.top, r: cur.right, b: groundY() }, rho: topH() * CORNER_IN, outside: false }
  }
  if (!config.perchWindows) return null
  const rect = windowRects().find((w) => w.id === loop.id)
  return rect ? { rect, rho: CORNER_OUT * config.scale, outside: true } : null
}

/** 圓角矩形拆成順時針的 8 段：上、右上角、右、右下角、下、左下角、左、左上角。 */
function loopSegments({ rect, rho, outside }) {
  const { l, t, r, b } = rect
  const p = Math.max(0, Math.min(rho, (r - l) / 2, (b - t) / 2))
  const segs = [
    { kind: 'line', ax: l + p, ay: t, bx: r - p, by: t, ux: 0, uy: -1 },
    { kind: 'arc', cx: r - p, cy: t + p, a0: -Math.PI / 2 },
    { kind: 'line', ax: r, ay: t + p, bx: r, by: b - p, ux: 1, uy: 0 },
    { kind: 'arc', cx: r - p, cy: b - p, a0: 0 },
    { kind: 'line', ax: r - p, ay: b, bx: l + p, by: b, ux: 0, uy: 1 },
    { kind: 'arc', cx: l + p, cy: b - p, a0: Math.PI / 2 },
    { kind: 'line', ax: l, ay: b - p, bx: l, by: t + p, ux: -1, uy: 0 },
    { kind: 'arc', cx: l + p, cy: t + p, a0: Math.PI },
  ]
  for (const s of segs) s.len = s.kind === 'line' ? Math.hypot(s.bx - s.ax, s.by - s.ay) : (Math.PI / 2) * p
  return { segs, p, outside, total: segs.reduce((a, s) => a + s.len, 0) || 1 }
}

/** 環上 frac 的位置；n 是身體朝的方向（螢幕內側朝裡、視窗外側朝外），t 是順時針的前進方向。 */
function pointOnLoop(path, frac) {
  let d = (((frac % 1) + 1) % 1) * path.total
  const last = path.segs[path.segs.length - 1]
  for (const s of path.segs) {
    if (d <= s.len || s === last) {
      const k = s.len ? Math.min(1, d / s.len) : 0
      let x
      let y
      let ux = s.ux
      let uy = s.uy
      if (s.kind === 'line') {
        x = s.ax + (s.bx - s.ax) * k
        y = s.ay + (s.by - s.ay) * k
      } else {
        const a = s.a0 + (k * Math.PI) / 2
        ux = Math.cos(a)
        uy = Math.sin(a)
        x = s.cx + ux * path.p
        y = s.cy + uy * path.p
      }
      const sign = path.outside ? 1 : -1
      return { x, y, nx: ux * sign, ny: uy * sign, tx: -uy, ty: ux }
    }
    d -= s.len
  }
  return null
}

/** 離 (x, y) 最近的直線段位置換成 frac，落地時用來貼上去。 */
function fracAt(path, x, y) {
  let best = Infinity
  let bestD = 0
  let d0 = 0
  for (const s of path.segs) {
    if (s.kind === 'line' && s.len > 0) {
      const k = clamp(((x - s.ax) * (s.bx - s.ax) + (y - s.ay) * (s.by - s.ay)) / (s.len * s.len), 0, 1)
      const dist = Math.hypot(s.ax + (s.bx - s.ax) * k - x, s.ay + (s.by - s.ay) * k - y)
      if (dist < best) {
        best = dist
        bestD = d0 + k * s.len
      }
    }
    d0 += s.len
  }
  return bestD / path.total
}

/** 畫 (0, -1) 朝上的螃蟹要轉幾度，身體才會朝著 n。 */
function angleOfNormal(nx, ny) {
  return Math.atan2(nx, -ny)
}

function approachAngle(a, target, rate) {
  const d = Math.atan2(Math.sin(target - a), Math.cos(target - a))
  return Math.abs(d) <= rate ? target : a + Math.sign(d) * rate
}

/**
 * 爬行類身體中心（視窗座標）。旋轉都繞這裡轉，從天花板放手翻正時才不會甩出畫面。
 * 攀爬型（黑熊）不跟著牆轉，貼在牆上時身體直立、離牆半個身寬，手腳伸過去扒著牆。
 */
function crawlCenter() {
  const h2 = topH() * 0.5
  if (mascotDef().climber) {
    const side = Math.abs(crawl.nx)
    const d = h2 + (CLIMB_GAP * config.scale - h2) * side
    return { x: actor.x + crawl.nx * d, y: feetY() + crawl.ny * d }
  }
  return { x: actor.x + crawl.nx * h2, y: feetY() + crawl.ny * h2 }
}

/** 攀爬型貼在牆上時，牆在身體的哪一邊（1 右、-1 左、0 不在牆上）。 */
function wallSide() {
  if (!crawlFree() || crawl.mode !== 'walk' || Math.abs(crawl.nx) < 0.7) return 0
  return crawl.nx < 0 ? 1 : -1
}

function crawlFall(vx, vy) {
  // 離開環的那一刻保持身體中心不動，之後以「轉正」的腳底位置做物理
  if (crawl.mode === 'walk') {
    const c = crawlCenter()
    actor.x = c.x
    actor.lift = groundY() - (c.y + topH() * 0.5)
  }
  crawl.nx = 0
  crawl.ny = -1
  crawl.mode = 'fall'
  crawl.vx = vx
  crawl.vy = vy
  crawl.spin = 0
  resetCrawlPlans()
}

/** 換地方（掉下去、落地）時，原本的計畫都作廢。 */
function resetCrawlPlans() {
  crawl.mission = null
  crawl.leaving = false
  crawl.seatX = null
  crawl.exitSide = null
  crawl.sitT = 0
  crawl.eatT = 0
  crawl.peek = false
}

function crawlLand(top, x) {
  const loop = top.kind === 'window' ? { kind: 'window', id: top.id } : { kind: 'screen' }
  const shape = loopShape(loop)
  if (!shape) return false
  const path = loopSegments(shape)
  const load = clamp(metrics.load || 0, 0, 100)
  const e = load / 100
  crawl.mode = 'walk'
  crawl.nx = 0
  crawl.ny = -1
  crawl.loop = loop
  crawl.frac = fracAt(path, x, top.y)
  crawl.move = Math.random() < 0.5 ? -1 : 1
  crawl.vx = 0
  crawl.vy = 0
  resetCrawlPlans()
  crawl.stayT = rand(10, 25) * (1 - 0.5 * e)
  crawl.missionT = rand(6, 16) * (1 - 0.5 * e)
  actor.pause = 0.4
  // 拖曳後放開落地：視窗縮回這台螢幕
  if (expanded) dropOnDisplay(cur.id)
  return true
}

/** 挑一個視窗去：記下要從天花板哪裡跳下去。 */
function pickCrawlMission() {
  const m = halfW() + 4
  const options = crawlTops().filter((s) => s.kind === 'window' && s.y - cur.top > topH() * 2.2)
  if (!options.length) return
  const pick = options[Math.floor(Math.random() * options.length)]
  crawl.mission = { id: pick.id, lx: rand(pick.x1 + m, pick.x2 - m) }
}

// ---------------------------------------------------------------- 攀爬型（黑熊）：不倒掛、從視窗側邊爬上去、吃食物

const REACH = 1.2          // 視窗底部離工具列多近才搆得到（乘上身高）
const WALL_CLIMB = [0.3, 0.55] // 牆最多爬到螢幕高度的幾成（每次隨機）
const FOOD_STILL_MS = 20000 // 視窗多久沒移動才放食物
const FOOD_COOLDOWN_MS = 25000 // 吃完多久之後才會再放
const FOOD_EXPIRE_MS = 120000 // 一直沒吃到就收掉

const foods = []           // { id: 視窗 id, off: 離視窗左緣多遠（px）, born }
const windowStill = new Map() // 視窗 id → { key: 位置大小, since: 從什麼時候沒再動 }
let lastAte = 0
let foodCheckT = 2

/** 環上可以走的那一段（從哪個 d 開始、多長）：螢幕是右牆 → 工具列 → 左牆，視窗是左側 → 頂端 → 右側。 */
function climberChain(path, onWindow) {
  const starts = []
  let d = 0
  for (const s of path.segs) {
    starts.push(d)
    d += s.len
  }
  const segs = onWindow ? [6, 7, 0, 1, 2] : [2, 3, 4, 5, 6]
  return { start: starts[segs[0]], len: segs.reduce((a, i) => a + path.segs[i].len, 0) }
}

function chainPos(path, chain, frac) {
  return clamp((frac * path.total - chain.start + path.total) % path.total, 0, chain.len)
}

function chainFrac(path, chain, u) {
  return ((chain.start + u) % path.total) / path.total
}

/** 站或坐在視窗頂端時，頂端上方至少要有多少空間（身高再多一點），頭才不會跑出螢幕。 */
function headroom() {
  return topH() + 10 * config.scale
}

/**
 * 黑熊爬不上這個視窗的原因，爬得上去就回傳 null。
 * 要底部貼近工具列（搆得到側邊）、頂端上方坐得下、頂端沒被別的視窗蓋住、旁邊有空間走過去。
 */
function climbIssue(r, topIds) {
  const reach = Math.round(topH() * REACH)
  const gap = Math.round(groundY() - r.b)
  const above = Math.round(r.t - cur.top)
  const m = halfW() * 2
  if (gap > reach) return `底部離工具列 ${gap}px，太高搆不到（要 ${reach}px 以內）`
  if (above < headroom()) return `頂端上方只有 ${above}px，黑熊目前 ${Math.round(topH())}px 高，坐不下（要 ${Math.round(headroom())}px 以上）`
  if (r.b - r.t <= topH() * 1.2) return `視窗太矮（${Math.round(r.b - r.t)}px）`
  if (!topIds.has(r.id)) return '頂端被其他視窗蓋住，或露出來的地方太窄'
  if (!(r.l - m > cur.left || r.r + m < cur.right)) return '左右兩邊都貼著螢幕邊緣，沒有地方走過去爬'
  if (!((sideRoom(r, -1) && sideClear(r, -1)) || (sideRoom(r, 1) && sideClear(r, 1)))) return '可以爬的那一側被其他視窗擋住了'
  return null
}

/** 底部貼近工具列、黑熊搆得到側邊的視窗。 */
function reachableWindows() {
  const topIds = new Set(crawlTops().filter((s) => s.kind === 'window').map((s) => s.id))
  return windowRects().filter((r) => !climbIssue(r, topIds))
}

/** 視窗這一側（-1 左、1 右）從底到頂有沒有被別的視窗擋住；被擋住的那一側爬不上去。 */
function sideClear(r, side) {
  const x = side < 0 ? r.l : r.r
  const bottom = Math.min(r.b, groundY()) - 6
  for (let k = 0; k <= 4; k++) {
    if (coveredAt(r.id, x, bottom + (r.t + 6 - bottom) * (k / 4))) return false
  }
  return true
}

/** 這一側旁邊有沒有空間可以走過去。 */
function sideRoom(r, side) {
  const m = halfW() + 6
  return side < 0 ? r.l - m * 2 > cur.left : r.r + m * 2 < cur.right
}

/** 走到視窗哪一側的地上，準備往上爬：挑離自己近、旁邊有空間、沒被擋住的那一側。 */
function climbSideOf(r) {
  const m = halfW() + 6
  const sides = []
  if (sideRoom(r, -1) && sideClear(r, -1)) sides.push({ side: -1, x: r.l - m })
  if (sideRoom(r, 1) && sideClear(r, 1)) sides.push({ side: 1, x: r.r + m })
  sides.sort((a, b) => Math.abs(a.x - actor.x) - Math.abs(b.x - actor.x))
  return sides[0] || null
}

/** 這一格要畫的食物位置（不是會吃東西的動物、或不在整個畫面模式就不畫）。 */
function drawableFoods() {
  if (!mascotDef().food || !crawlFree() || !config.perchWindows) return []
  // 站在旁邊吃的動物（foodReach）：吃的時候食物留在原地照常畫
  const list = crawl.eatT > 0 && crawl.eatFood ? [...foods, crawl.eatFood] : foods
  return list.map(foodPos).filter(Boolean)
}

/**
 * 要停在哪裡吃食物 p：一般走到正上方；有 foodReach 的停在旁邊，嘴巴剛好碰到食物。
 * 優先站在現在所在的那一側，那一側超出 lo..hi（這段可以走的範圍）就換另一側，兩邊都不夠就盡量靠近。
 * dir 是吃的時候面向哪邊。
 */
function eatSpot(p, lo, hi) {
  const reach = (mascotDef().foodReach || 0) * config.scale
  if (!reach) return { x: p.x, dir: 0 }
  const near = actor.x <= p.x ? -1 : 1
  let x = p.x + near * reach
  if (x < lo || x > hi) {
    const other = p.x - near * reach
    x = other >= lo && other <= hi ? other : clamp(x, lo, hi)
  }
  return { x, dir: x <= p.x ? 1 : -1 }
}

/**
 * 食物的位置（視窗座標）。食物有三種狀態：
 *   放在視窗頂端（id 是那個視窗，off 是離視窗左緣多遠，跟著視窗走）
 *   往下掉（id 是 null，sx / sy 是螢幕座標，vy 是下墜速度）
 *   落在工具列上（id 是 null、landed 是 true）
 */
function foodPos(f) {
  if (f.id === null) return { x: f.sx - winOrigin.x, y: f.sy - winOrigin.y }
  const w = windowsScreen.find((x) => x.id === f.id)
  if (!w) return { x: f.sx - winOrigin.x, y: f.sy - winOrigin.y }
  return { x: w.x - winOrigin.x + f.off, y: w.y - winOrigin.y }
}

/** 在某個視窗頂端放一顆食物。 */
function placeFood(id, x) {
  const w = windowsScreen.find((v) => v.id === id)
  if (!w) return
  const p = { x, y: w.y - winOrigin.y }
  foods.push({ id, off: x - (w.x - winOrigin.x), sx: p.x + winOrigin.x, sy: p.y + winOrigin.y, vy: 0, landed: false, born: performance.now() })
}

/** 食物所在的視窗還在不在（關掉、縮小、最大化、移到別的螢幕都算不在）。 */
function foodWindowGone(f) {
  return f.id !== null && !windowRects().some((r) => r.id === f.id)
}

/** 食物離開視窗，從現在的位置往下掉。 */
function dropFood(f) {
  f.id = null
  f.vy = 0
  f.landed = false
}

/** 記下每個視窗從什麼時候開始沒再移動；視窗不見了，它上面的食物就掉下來（被蓋住的在 stepFoods 處理）。 */
function trackWindowStillness() {
  const now = performance.now()
  const seen = new Set()
  for (const w of windowsScreen) {
    const key = `${w.x},${w.y},${w.w},${w.h}`
    const prev = windowStill.get(w.id)
    if (!prev || prev.key !== key) windowStill.set(w.id, { key, since: now })
    seen.add(w.id)
  }
  for (const id of windowStill.keys()) if (!seen.has(id)) windowStill.delete(id)
  for (const f of foods) if (foodWindowGone(f)) dropFood(f)
}

/** 食物往下掉：碰到的第一個上緣（其他視窗頂端或工具列）就停在那裡。 */
function stepFoods(dt) {
  for (const f of foods) {
    if (f.id !== null) {
      const at = foodPos(f)
      // 視窗不見了，或食物那個位置被別的視窗蓋住了：掉下去
      if (foodWindowGone(f) || coveredAt(f.id, at.x, at.y)) {
        dropFood(f)
      } else {
        // 跟著視窗走，順便記下螢幕座標，視窗突然不見時才知道從哪裡開始掉
        const p = foodPos(f)
        f.sx = p.x + winOrigin.x
        f.sy = p.y + winOrigin.y
        continue
      }
    }
    if (f.landed) {
      f.sy = groundY() + winOrigin.y // 工具列高度可能變了
      continue
    }
    const x = clamp(f.sx - winOrigin.x, cur.left + 20, cur.right - 20)
    const y0 = f.sy - winOrigin.y
    f.vy += GRAVITY * dt
    const y1 = y0 + f.vy * dt
    let hit = null
    for (const s of crawlTops()) {
      if (y0 <= s.y + 0.5 && y1 >= s.y && x >= s.x1 && x <= s.x2 && (!hit || s.y < hit.y)) hit = s
    }
    if (!hit && y1 >= groundY()) hit = crawlTops()[0]
    f.sx = x + winOrigin.x
    if (!hit) {
      f.sy = y1 + winOrigin.y
    } else if (hit.kind === 'window') {
      const w = windowsScreen.find((v) => v.id === hit.id)
      f.id = hit.id
      f.off = x - (w.x - winOrigin.x)
      f.sy = hit.y + winOrigin.y
    } else {
      f.landed = true
      f.sy = groundY() + winOrigin.y
    }
  }
}

/** 有視窗一段時間沒被移動，就在它頂端偷偷放一顆食物（一次只放一顆）。 */
function updateFood(dt) {
  const now = performance.now()
  for (let i = foods.length - 1; i >= 0; i--) if (now - foods[i].born > FOOD_EXPIRE_MS) foods.splice(i, 1)
  stepFoods(dt)
  foodCheckT -= dt
  if (foodCheckT > 0) return
  foodCheckT = 2
  const def = mascotDef()
  if (!def.food || !crawlFree() || !config.perchWindows || foods.length || now - lastAte < FOOD_COOLDOWN_MS) return
  const m = halfW() + 10
  const candidates = reachableWindows().filter((r) => {
    const still = windowStill.get(r.id)
    return still && now - still.since >= FOOD_STILL_MS
  })
  if (!candidates.length) return
  const r = candidates[Math.floor(Math.random() * candidates.length)]
  const top = crawlTops().find((s) => s.kind === 'window' && s.id === r.id && s.x2 - s.x1 > m * 2)
  if (top) placeFood(r.id, rand(top.x1 + m, top.x2 - m))
}

/**
 * 走到食物旁邊：拿起來坐著吃（有 foodReach 的是站在旁邊吃，食物留在原地，dir 是面向哪邊）。
 * 拿到就開始算冷卻，吃到一半不會又冒出一顆。
 */
function startEating(food, dir = 0) {
  foods.splice(foods.indexOf(food), 1)
  crawl.eatFood = mascotDef().foodReach ? food : null
  crawl.eatDir = dir
  lastAte = performance.now()
  crawl.eatT = 4
  crawl.sitT = 0
  actor.speed = 0 // 馬上停下來坐著吃，不要等慢慢減速
}

/** 黑熊在環上的一步：沿著可以走的那一段走，依目標決定方向。 */
function stepClimber(dt, e, path, onWindow) {
  const scale = config.scale
  const m = halfW() + 4
  const chain = climberChain(path, onWindow)
  let u = chainPos(path, chain, crawl.frac)
  const rect = onWindow ? loopShape(crawl.loop).rect : null

  let speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.pow(e, 1.2)) * speedFactor()
  if (crawl.boost > 0) {
    crawl.boost -= dt
    speed = Math.max(speed, 200)
  }
  let goal = null // 這一段上的目標位置（u）
  crawl.peek = false

  if (onWindow) {
    const food = foods.find((f) => f.id === crawl.loop.id)
    if (crawl.eatT > 0) {
      // 坐著抱著食物吃
      crawl.eatT -= dt
      speed = 0
      if (crawl.eatT <= 0) crawl.sitT = rand(5, 10)
    } else if (food && !crawl.leaving) {
      crawl.sitT = 0 // 站起來走過去，不是坐著滑過去
      const p = foodPos(food)
      if (p) {
        const spot = eatSpot(p, rect.l + m, rect.r - m)
        goal = chainPos(path, chain, fracAt(path, spot.x, p.y))
        speed = Math.max(speed, MISSION_SPEED * scale * 0.7)
        if (Math.abs(goal - u) < 3) {
          startEating(food, spot.dir)
          goal = null
        }
      }
    } else if (crawl.sitT > 0) {
      crawl.sitT -= dt
      speed = 0
      if (crawl.sitT <= 0) crawl.leaving = true
    } else if (!crawl.leaving) {
      // 剛爬上來：走到頂端某個地方坐下來
      if (crawl.seatX === null) crawl.seatX = rand(rect.l + m, rect.r - m)
      goal = chainPos(path, chain, fracAt(path, crawl.seatX, rect.t))
      speed = Math.max(speed, MISSION_SPEED * scale * 0.6) // 有目的地時不要慢吞吞
      if (Math.abs(goal - u) < 3) {
        crawl.sitT = rand(6, 14) * (1 - 0.5 * e)
        actor.speed = 0 // 走到了就馬上坐下
        goal = null
      }
    }
    // 食物在別的地方（工具列上或別的視窗）：不坐了，下去找
    if (!food && foods.length && crawl.eatT <= 0 && !crawl.leaving) {
      crawl.leaving = true
      crawl.sitT = 0
    }
    if (crawl.leaving) {
      // 待夠了：從比較近、旁邊又有空間的那一側爬下來（貼著螢幕邊的那一側下去會跑出畫面）
      if (crawl.exitSide === null) {
        // 被擋住的那一側爬下去會被判定蓋住而直接掉下來，所以也要避開
        const leftOk = sideRoom(rect, -1) && sideClear(rect, -1)
        const rightOk = sideRoom(rect, 1) && sideClear(rect, 1)
        const nearLeft = u < chain.len / 2
        const left = leftOk === rightOk ? nearLeft : leftOk
        crawl.exitSide = left ? 0 : chain.len
      }
      goal = crawl.exitSide
      speed = Math.max(speed, MISSION_SPEED * scale * 0.6)
      if (Math.abs(goal - u) < 3) {
        climbDown(rect, goal === 0 ? -1 : 1)
        return
      }
    }
  } else {
    const limitY = cur.top + (groundY() - cur.top) * (1 - crawl.climbLimit)
    // 牆只爬到一半：換算成這一段上的範圍
    const pR = pointOnLoop(path, chainFrac(path, chain, 0))
    const uMin = clamp(limitY - pR.y, 0, chain.len)
    const uMax = chain.len - uMin
    const food = foods[0]
    let busy = false
    if (crawl.eatT > 0) {
      // 在工具列上坐著吃（食物從視窗掉下來的時候）
      busy = true
      crawl.eatT -= dt
      speed = 0
      if (crawl.eatT <= 0) crawl.sitT = rand(3, 6)
    } else if (crawl.sitT > 0) {
      busy = true
      crawl.sitT -= dt
      speed = 0
    } else if (food && food.id === null && food.landed) {
      // 食物掉在工具列上：直接走過去吃
      crawl.mission = null
      busy = true
      const p = foodPos(food)
      const spot = eatSpot(p, cur.left + m, cur.right - m)
      goal = chainPos(path, chain, fracAt(path, spot.x, groundY()))
      speed = Math.max(speed, MISSION_SPEED * scale * 0.7)
      if (Math.abs(goal - u) < 3) {
        startEating(food, spot.dir)
        goal = null
      }
    } else if (food && food.id === null) {
      busy = true // 食物還在往下掉，等它落地
      speed = 0
    } else if (!crawl.mission && food) {
      const r = reachableWindows().find((w) => w.id === food.id)
      const side = r && climbSideOf(r)
      if (side) crawl.mission = { id: r.id, side: side.side, x: side.x }
    }
    if (crawl.mission && !busy) {
      const r = reachableWindows().find((w) => w.id === crawl.mission.id)
      if (!r) {
        crawl.mission = null
      } else {
        crawl.mission.x = crawl.mission.side < 0 ? r.l - m : r.r + m
        goal = chainPos(path, chain, fracAt(path, crawl.mission.x, groundY()))
        speed = Math.max(speed, MISSION_SPEED * scale)
        if (Math.abs(goal - u) < 3) {
          climbUp(r, crawl.mission.side)
          return
        }
      }
    }
    if (goal === null && !busy) {
      // 沒事做：走走停停，走到牆上就往上爬，爬到一半停下來東張西望再爬下來
      if (actor.pause > 0) {
        actor.pause -= dt
        speed = 0
        crawl.peek = crawlPose() === 'climb'
      } else {
        const idleChance = e < 0.25 ? 0.09 : e < 0.55 ? 0.02 : 0
        if (idleChance > 0 && Math.random() < idleChance * dt * 10) actor.pause = 0.6 + Math.random() * 2.2
        if (Math.random() < 0.06 * dt) crawl.move *= -1
      }
      if ((u <= uMin + 0.5 && crawl.move < 0) || (u >= uMax - 0.5 && crawl.move > 0)) {
        crawl.move *= -1
        actor.pause = rand(1.5, 3)
        crawl.climbLimit = rand(WALL_CLIMB[0], WALL_CLIMB[1])
      }
      if (config.perchWindows) {
        crawl.missionT -= dt
        if (crawl.missionT <= 0) {
          crawl.missionT = rand(8, 18) * (1 - 0.5 * e)
          const options = reachableWindows()
          const r = options[Math.floor(Math.random() * options.length)]
          const side = r && climbSideOf(r)
          if (side) crawl.mission = { id: r.id, side: side.side, x: side.x }
        }
      }
    }
    crawl.wallRange = [uMin, uMax]
  }

  if (rolling()) {
    // 連點後捲成球滾走（彩蛋）：不管原本要去哪；滾到牆邊就彈回來，不會滾上牆
    goal = null
    speed = actor.speed = ROLL_SPEED * scale
    const onWall = Math.abs(crawl.nx) > 0.5
    if (onWall && !egg.rollBounced) crawl.move *= -1
    egg.rollBounced = onWall
  } else if (curled() || fainted()) {
    // 捲成球、累倒：原地不動，位置還是照常對齊（視窗被拖動時跟著走）
    goal = null
    speed = actor.speed = 0
  } else if (egg.dizzy > 0 && goal === null) {
    // 頭暈：爬得慢、一直搞錯方向
    speed = Math.min(speed, 40 * scale)
    if (Math.random() < 1.2 * dt) crawl.move *= -1
  }
  if (goal !== null) {
    crawl.move = goal >= u ? 1 : -1
    speed = Math.min(speed, Math.abs(goal - u) / dt)
  }
  actor.speed += (speed - actor.speed) * Math.min(1, dt * 4)
  const step = actor.speed * dt
  let next = clamp(u + crawl.move * step, 0, chain.len)
  // 在螢幕上不爬過牆的一半（原本就在範圍外的話，只能往範圍裡走）
  if (!onWindow) next = clamp(next, Math.min(crawl.wallRange[0], u), Math.max(crawl.wallRange[1], u))
  u = next
  crawl.frac = chainFrac(path, chain, u)
  placeOnLoop(path, dt, step)
  if (crawl.eatT > 0 && crawl.eatDir) actor.dir = crawl.eatDir // 站在旁邊吃的時候面向食物
}

/** 依 crawl.frac 擺好位置、法線、角度與腳步（螃蟹和黑熊共用）。 */
function placeOnLoop(path, dt, step) {
  const pt = pointOnLoop(path, crawl.frac)
  actor.x = pt.x
  actor.lift = groundY() - pt.y
  crawl.nx = pt.nx
  crawl.ny = pt.ny
  // 攀爬型一直保持直立（在牆上是扒著牆，不是轉過去站在牆上）
  const target = mascotDef().climber ? 0 : angleOfNormal(pt.nx, pt.ny)
  crawl.angle = approachAngle(crawl.angle, target, dt * 10)
  // 前進方向投影到牠自己的左右，決定腳往哪邊擺、臉朝哪邊
  const along = (pt.tx * Math.cos(target) + pt.ty * Math.sin(target)) * crawl.move
  actor.dir = along >= 0 ? 1 : -1
  actor.phase += (step / (strideOf() * config.scale)) * Math.PI * 2 + dt * 1.1
  return pt
}

/** 從地上換到視窗的側邊，準備往上爬。 */
function climbUp(r, side) {
  const loop = { kind: 'window', id: r.id }
  const shape = loopShape(loop)
  if (!shape) return
  const path = loopSegments(shape)
  crawl.loop = loop
  crawl.frac = fracAt(path, side < 0 ? r.l : r.r, Math.min(r.b, groundY()) - 12)
  crawl.mission = null
  crawl.leaving = false
  crawl.seatX = null
  crawl.exitSide = null
  crawl.sitT = 0
  crawl.eatT = 0
  actor.pause = 0
  placeOnLoop(path, 0, 0) // 這一格就擺到新位置，不然會閃一下舊的
}

/** 從視窗側邊爬下來：搆得到地面就直接走回工具列上，太高就跳下去。 */
function climbDown(r, side) {
  const m = halfW() + 6
  crawl.leaving = false
  crawl.seatX = null
  crawl.exitSide = null
  if (groundY() - r.b <= topH() * REACH) {
    const shape = loopShape({ kind: 'screen' })
    const path = loopSegments(shape)
    crawl.loop = { kind: 'screen' }
    crawl.frac = fracAt(path, side < 0 ? r.l - m : r.r + m, groundY())
    crawl.move = side
    crawl.missionT = rand(8, 18)
    actor.pause = 0.5
    placeOnLoop(path, 0, 0)
  } else {
    crawlFall(side * 90, 0)
  }
}

function stepCrawlFree(dt, load) {
  const scale = config.scale
  const e = load / 100

  if (drag && drag.moved) {
    // 被抓著：轉正、腳亂蹬
    crawl.mode = 'held'
    crawl.mission = null
    crawl.angle = approachAngle(crawl.angle, 0, dt * 10)
    actor.speed = 0
    actor.phase += dt * 16
    return
  }

  if (crawl.mode !== 'walk') {
    stepCrawlFall(dt)
    return
  }

  const shape = loopShape(crawl.loop)
  if (!shape) {
    // 爬著的視窗關掉、縮小或最大化了：掉下去
    crawlFall(0, 0)
    return
  }
  const path = loopSegments(shape)
  const onWindow = crawl.loop.kind === 'window'

  // 爬著的地方被別的視窗蓋住了（例如使用者把另一個視窗拉到前面）：掉下去
  if (onWindow && coveredAt(crawl.loop.id, actor.x, feetY())) {
    crawlFall(crawl.nx * 60, 0)
    return
  }

  if (stayPut()) {
    // 打字、睡覺中：停在原地，位置照常對齊（視窗被拖動時跟著走）
    actor.speed = 0
    placeOnLoop(path, dt, 0)
    return
  }

  if (mascotDef().climber) {
    stepClimber(dt, e, path, onWindow)
    return
  }

  // 速度跟工具列模式一樣：負載越高越快；有目的地時不會慢吞吞
  let speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.pow(e, 1.2)) * speedFactor()
  if (crawl.boost > 0) {
    crawl.boost -= dt
    speed = Math.max(speed, 260)
  }

  if (crawl.mission) {
    const target = crawlTops().find((s) => s.id === crawl.mission.id && crawl.mission.lx >= s.x1 && crawl.mission.lx <= s.x2)
    if (!target || onWindow) {
      crawl.mission = null
    } else {
      speed = Math.max(speed, MISSION_SPEED * scale)
      const goal = fracAt(path, crawl.mission.lx, cur.top)
      const delta = ((goal - crawl.frac + 1.5) % 1) - 0.5
      crawl.move = delta >= 0 ? 1 : -1
      const remain = Math.abs(delta) * path.total
      if (remain < 3) {
        // 爬到視窗正上方的天花板了：放手跳下去
        crawlFall(0, 0)
        return
      }
      speed = Math.min(speed, remain / dt)
    }
  }

  // 低負載時走走停停、偶爾自己轉向；有目的地時不停
  if (!crawl.mission && actor.pause > 0) {
    actor.pause -= dt
    speed = 0
  } else if (!crawl.mission) {
    const idleChance = e < 0.25 ? 0.09 : e < 0.55 ? 0.02 : 0
    if (idleChance > 0 && Math.random() < idleChance * dt * 10) actor.pause = 0.6 + Math.random() * 2.2
    if (Math.random() < 0.08 * dt) crawl.move *= -1
  }
  if (curled() || fainted()) speed = actor.speed = 0
  if (egg.dizzy > 0) {
    // 頭暈：爬得慢、一直搞錯方向
    speed = Math.min(speed, 40 * scale)
    if (!crawl.mission && Math.random() < 1.2 * dt) crawl.move *= -1
  }
  actor.speed += (speed - actor.speed) * Math.min(1, dt * 4)

  const step = actor.speed * dt
  crawl.frac = (crawl.frac + (crawl.move * step) / path.total + 1) % 1
  const pt = pointOnLoop(path, crawl.frac)
  actor.x = pt.x
  actor.lift = groundY() - pt.y
  crawl.nx = pt.nx
  crawl.ny = pt.ny

  const target = angleOfNormal(pt.nx, pt.ny)
  crawl.angle = approachAngle(crawl.angle, target, dt * 10)
  // 螃蟹橫著走：前進方向投影到牠自己的左右，決定腳往哪邊擺
  const along = (pt.tx * Math.cos(target) + pt.ty * Math.sin(target)) * crawl.move
  actor.dir = along >= 0 ? 1 : -1
  actor.phase += (step / (strideOf() * scale)) * Math.PI * 2 + dt * 1.1

  if (onWindow) {
    crawl.stayT -= dt
    if (crawl.stayT <= 0) crawl.leaving = true
    // 待夠了，爬到側邊或底部時往外跳下去
    if (crawl.leaving && (Math.abs(pt.nx) > 0.9 || pt.ny > 0.9)) {
      crawlFall(pt.nx * 200 + pt.tx * crawl.move * 60, pt.ny * 120 - 120)
    }
  } else if (!crawl.mission && config.perchWindows) {
    crawl.missionT -= dt
    if (crawl.missionT <= 0) {
      crawl.missionT = rand(6, 16) * (1 - 0.5 * e)
      pickCrawlMission()
    }
  }
}

function stepCrawlFall(dt) {
  const m = halfW() + 4
  const x0 = actor.x
  const y0 = feetY()
  crawl.vy += GRAVITY * dt
  let x = x0 + crawl.vx * dt
  let y = y0 + crawl.vy * dt
  if (x < cur.left + m) { x = cur.left + m; crawl.vx = Math.abs(crawl.vx) * 0.4 }
  if (x > cur.right - m) { x = cur.right - m; crawl.vx = -Math.abs(crawl.vx) * 0.4 }
  if (y < cur.top + topH()) { y = cur.top + topH(); crawl.vy = Math.max(0, crawl.vy) }
  if (Math.abs(crawl.spin) > 1.5) {
    // 被丟出去：在空中翻滾，越轉越慢
    crawl.angle += crawl.spin * dt
    crawl.spin = approach(crawl.spin, 0, dt * 5)
  } else {
    crawl.spin = 0
    crawl.angle = approachAngle(crawl.angle, 0, dt * 9) // 在空中翻正
  }
  actor.speed = 0
  actor.phase += dt * 16

  // 往下掉時，碰到的第一個上緣就落在那裡
  if (crawl.vy >= 0) {
    let hit = null
    for (const s of crawlTops()) {
      if (y0 <= s.y + 0.5 && y >= s.y && x >= s.x1 && x <= s.x2 && (!hit || s.y < hit.y)) hit = s
    }
    if (!hit && y >= groundY()) hit = crawlTops()[0]
    if (hit) {
      actor.x = x
      actor.lift = groundY() - hit.y
      if (crawlLand(hit, x)) return
    }
  }
  actor.x = x
  actor.lift = groundY() - Math.min(y, groundY())
}

function updateBlink(dt) {
  actor.nextBlink -= dt
  if (actor.nextBlink <= 0) {
    actor.blink = Math.min(1, actor.blink + dt * 12)
    if (actor.blink >= 1) actor.nextBlink = 2 + Math.random() * 5
  } else if (actor.blink > 0) {
    actor.blink = Math.max(0, actor.blink - dt * 10)
  }
}
