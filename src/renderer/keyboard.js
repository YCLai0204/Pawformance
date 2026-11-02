'use strict'

/**
 * 打字時變出來給吉祥物亂拍的小鍵盤（每種吉祥物共用）。跟吉祥物一樣是 Canvas 即時畫的，沒有圖檔。
 *
 * 座標原點放在鍵盤「底部中心」，往上是負的，單位是 scale = 1 時的 px（呼叫端自己縮放）。
 * 正面稍微俯視：上面是放鍵帽的斜面（後窄前寬），下面一條是鍵盤的前緣。
 *
 *   w      鍵盤寬度
 *   pop    出現到幾成（0..1，可以稍微超過 1，彈出來時會大一點再縮回去）
 *   lit    被拍到亮起來的鍵 [{ row, frac, life }]：row 0 是最後一排，frac 是在那一排的左右位置（0..1），life 1 → 0 慢慢暗掉
 *   jolt   被拍到震一下（0..1）
 *   hue    亮起來的顏色（跟吉祥物一樣跟著負載從青色變紅色）
 *
 * 吉祥物站在鍵盤上時，腳底要往上抬 STAND（站在斜面中間，不是站在最後面那條邊上）。
 */
;(function () {
const H = 14          // 整個鍵盤的高度
const FRONT = 4       // 前緣的高度
const BACK = 0.86     // 最後面那條邊是前面的幾成寬
const ROWS = 3
const PITCH = 7.2     // 一顆鍵大概多寬
const STAND = 9

const C = {
  edge: '#15171b',
  front: '#2a2e36',
  plate: '#3b404b',
  plateHi: '#4a505c',
  key: '#e7eaef',
  keyLow: '#aab0bb',
}

/** 第 row 排的上緣 y、高度、寬度（後面那排窄、前面那排寬）。 */
function rowBox(w, row) {
  const top = -H + 1.4
  const depth = H - FRONT - 2.4
  const y = top + (depth / ROWS) * row
  const t = (row + 0.5) / ROWS
  const width = (w * BACK + (w - w * BACK) * t) - 7
  return { y, h: depth / ROWS - 0.7, width }
}

/** 這一排有幾顆鍵；最前面那排中間是一條長長的空白鍵，兩邊各幾顆。 */
function keysIn(w, row) {
  return Math.max(3, Math.round(rowBox(w, row).width / PITCH))
}

/** 第 row 排、左右位置 frac 的那一顆鍵的中心（拍到時從這裡噴出字來）。 */
function keyPos(w, row, frac) {
  const b = rowBox(w, row)
  return { x: -b.width / 2 + b.width * Math.max(0, Math.min(1, frac)), y: b.y + b.h / 2 }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function draw(ctx, { w = 90, pop = 1, lit = [], jolt = 0, hue = 186 } = {}) {
  if (pop <= 0.01) return
  ctx.save()
  // 從底部中心彈出來；被拍到時整個往下壓一點、往兩邊扁一點
  ctx.scale(pop * (1 + jolt * 0.03), pop * (1 - jolt * 0.06))
  ctx.globalAlpha *= Math.min(1, pop * 1.5)
  ctx.lineJoin = 'round'

  const back = w * BACK

  // 影子
  ctx.save()
  ctx.globalAlpha *= 0.25
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.ellipse(0, 1, w * 0.52, 3, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 前緣
  roundRect(ctx, -w / 2, -FRONT - 1, w, FRONT + 1, 2)
  ctx.fillStyle = C.front
  ctx.fill()
  ctx.lineWidth = 1.2
  ctx.strokeStyle = C.edge
  ctx.stroke()

  // 放鍵帽的斜面（後窄前寬）
  ctx.beginPath()
  ctx.moveTo(-back / 2 + 2, -H)
  ctx.lineTo(back / 2 - 2, -H)
  ctx.quadraticCurveTo(back / 2, -H, back / 2 + 0.6, -H + 1.6)
  ctx.lineTo(w / 2, -FRONT)
  ctx.lineTo(-w / 2, -FRONT)
  ctx.lineTo(-back / 2 - 0.6, -H + 1.6)
  ctx.quadraticCurveTo(-back / 2, -H, -back / 2 + 2, -H)
  ctx.closePath()
  const g = ctx.createLinearGradient(0, -H, 0, -FRONT)
  g.addColorStop(0, C.plateHi)
  g.addColorStop(1, C.plate)
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = 1.2
  ctx.strokeStyle = C.edge
  ctx.stroke()

  // 哪幾顆鍵亮著（同一顆被拍好幾下取最亮的）
  const glow = new Map()
  for (const l of lit) {
    const n = keysIn(w, l.row)
    const i = Math.min(n - 1, Math.floor(l.frac * n))
    const id = `${l.row}:${i}`
    glow.set(id, Math.max(glow.get(id) || 0, l.life))
  }

  for (let row = 0; row < ROWS; row++) {
    const b = rowBox(w, row)
    const n = keysIn(w, row)
    const kw = b.width / n
    // 最前面那排：中間幾顆合成空白鍵
    const spaceFrom = row === ROWS - 1 ? Math.floor(n * 0.3) : -1
    const spaceTo = row === ROWS - 1 ? n - Math.floor(n * 0.3) : -1
    for (let i = 0; i < n; i++) {
      if (i > spaceFrom && i < spaceTo) continue
      const span = i === spaceFrom ? spaceTo - spaceFrom : 1
      const x = -b.width / 2 + kw * i + 0.5
      const width = kw * span - 1
      // 空白鍵用它涵蓋的任何一顆來判斷有沒有被拍到
      let on = 0
      for (let j = i; j < i + span; j++) on = Math.max(on, glow.get(`${row}:${j}`) || 0)
      const press = on > 0.6 ? 0.7 : 0
      ctx.fillStyle = C.keyLow
      roundRect(ctx, x, b.y + 0.6 + press, width, b.h, 0.8)
      ctx.fill()
      roundRect(ctx, x, b.y + press, width, b.h - 0.5, 0.8)
      ctx.fillStyle = C.key
      ctx.fill()
      if (on > 0) {
        ctx.save()
        ctx.globalAlpha *= on
        ctx.shadowColor = `hsl(${hue}, 95%, 55%)`
        ctx.shadowBlur = 6
        ctx.fillStyle = `hsl(${hue}, 85%, 47%)`
        ctx.fill()
        ctx.restore()
      }
    }
  }
  ctx.restore()
}

/** 鍵盤變出來、收起來時的一團煙（t 0 → 1 散開淡掉），原點一樣是鍵盤底部中心。 */
function drawPoof(ctx, { w = 90, t = 0 } = {}) {
  if (t <= 0 || t >= 1) return
  ctx.save()
  ctx.globalAlpha *= (1 - t) * 0.8
  ctx.fillStyle = '#f2f4f7'
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const r = (3 + t * 5) * (i % 2 ? 1 : 1.3)
    ctx.beginPath()
    ctx.ellipse(Math.cos(a) * (w * 0.32 + t * 12), -H / 2 + Math.sin(a) * (5 + t * 7), r, r * 0.85, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

window.KeyboardArt = { draw, drawPoof, keyPos, H, STAND, ROWS }
})()
