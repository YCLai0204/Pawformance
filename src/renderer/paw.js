'use strict'

/**
 * 兩個小腳掌（像設定視窗標題列上的 🐾），給 exe 圖示（scripts/make-icon.js）和設定視窗的工作列圖示用。
 * 自己用向量畫，不靠表情符號的字型，每台電腦看起來都一樣。
 *
 * 畫在 100×100 的格子裡：左下一個大一點、右上一個小一點，斜斜地往右上走。
 * 咖啡色的腳掌加一圈白邊，深色、淺色的工作列上都看得清楚；太小的圖示（20px 以下）只畫一個腳掌，不然糊成一團。
 */
;(function () {
  const COLOR = { top: '#9a6a4f', bottom: '#6b4532', edge: '#ffffff', shine: 'rgba(255, 255, 255, 0.28)' }

  // 一個腳掌（中心在原點，大約 ±50 的範圍）：下面一塊圓圓的肉球，上面四個趾頭排成一個弧
  const PAD = { y: 16, rx: 27, ry: 22 }
  const TOES = [
    { x: -31, y: -12, rx: 10.5, ry: 13, rot: -0.45 },
    { x: -11, y: -30, rx: 11, ry: 14, rot: -0.15 },
    { x: 11, y: -30, rx: 11, ry: 14, rot: 0.15 },
    { x: 31, y: -12, rx: 10.5, ry: 13, rot: 0.45 },
  ]

  function padPath(ctx) {
    // 肉球：上面窄一點、下面寬一點的圓角三角形，比單純的橢圓更像腳掌
    const { y, rx, ry } = PAD
    ctx.beginPath()
    ctx.moveTo(0, y - ry)
    ctx.bezierCurveTo(rx * 0.75, y - ry, rx * 1.1, y + ry * 0.2, rx * 0.8, y + ry * 0.75)
    ctx.bezierCurveTo(rx * 0.55, y + ry * 1.05, rx * 0.2, y + ry * 0.8, 0, y + ry * 0.8)
    ctx.bezierCurveTo(-rx * 0.2, y + ry * 0.8, -rx * 0.55, y + ry * 1.05, -rx * 0.8, y + ry * 0.75)
    ctx.bezierCurveTo(-rx * 1.1, y + ry * 0.2, -rx * 0.75, y - ry, 0, y - ry)
    ctx.closePath()
  }

  function shapes(ctx, each) {
    padPath(ctx)
    each()
    for (const t of TOES) {
      ctx.beginPath()
      ctx.ellipse(t.x, t.y, t.rx, t.ry, t.rot, 0, Math.PI * 2)
      each()
    }
  }

  /** 畫一個腳掌：先一圈白邊，再填咖啡色（上淺下深），左上角一點亮光。 */
  function drawPaw(ctx, { edge = 7 } = {}) {
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineWidth = edge * 2
    ctx.strokeStyle = COLOR.edge
    shapes(ctx, () => ctx.stroke())
    const g = ctx.createLinearGradient(0, -45, 0, 40)
    g.addColorStop(0, COLOR.top)
    g.addColorStop(1, COLOR.bottom)
    ctx.fillStyle = g
    shapes(ctx, () => ctx.fill())
    // 肉球上的亮光
    ctx.fillStyle = COLOR.shine
    ctx.beginPath()
    ctx.ellipse(-9, PAD.y - 8, 9, 5, -0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  /** 在 100×100 的格子裡畫圖示：single 為 true 時只畫一個大腳掌。 */
  function drawPaws(ctx, { single = false } = {}) {
    if (single) {
      ctx.save()
      ctx.translate(50, 52)
      ctx.scale(0.82, 0.82)
      drawPaw(ctx, { edge: 6 })
      ctx.restore()
      return
    }
    // 右上那個先畫，左下那個蓋在上面一點點
    for (const [x, y, s] of [[70, 30, 0.5], [33, 66, 0.58]]) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(0.45)
      ctx.scale(s, s)
      drawPaw(ctx)
      ctx.restore()
    }
  }

  /** 畫成 size×size 的 PNG data URL。 */
  function renderIcon(size) {
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const ctx = c.getContext('2d')
    ctx.scale(size / 100, size / 100)
    drawPaws(ctx, { single: size <= 20 })
    return c.toDataURL('image/png')
  }

  window.PawArt = { drawPaws, renderIcon }
})()
