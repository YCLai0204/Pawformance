'use strict'

/**
 * 冒險模式的 Q 版圖（敵人、收藏品、裝備、材料），全部用 canvas 畫，不用任何圖檔。
 * 每一種東西在 rpg-data.js 裡寫了 art：{ shape: 畫法, c: [主色, 副色], v: 變化 }。
 * 畫的時候原點在中間，範圍大約是 -50～50（呼叫的人自己 translate、scale）。
 * 敵人都有一張皺眉的小臉，看得出是「壞東西」但還是可愛；收藏品沒有臉，旁邊有一點閃光。
 */
;(function () {
  const INK = '#3b2f2a' // 描邊的深咖啡色，跟吉祥物的畫風一樣

  // ---------------------------------------------------------------- 小工具

  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16)
    let r = (n >> 16) & 255
    let g = (n >> 8) & 255
    let b = n & 255
    if (k < 0) {
      r *= 1 + k; g *= 1 + k; b *= 1 + k
    } else {
      r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k
    }
    return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`
  }

  function paint(c, fill, line = INK, w = 3) {
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (line) {
      c.lineWidth = w
      c.strokeStyle = line
      c.lineJoin = 'round'
      c.lineCap = 'round'
      c.stroke()
    }
  }

  function ellipse(c, x, y, rx, ry, fill, line, w, rot = 0) {
    c.beginPath()
    c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2)
    paint(c, fill, line, w)
  }

  function rrect(c, x, y, w, h, r, fill, line, lw) {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    paint(c, fill, line, lw)
  }

  function poly(c, pts, fill, line, w, close = true) {
    c.beginPath()
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    if (close) c.closePath()
    paint(c, close ? fill : null, line, w)
  }

  function line(c, x1, y1, x2, y2, color = INK, w = 3) {
    c.beginPath()
    c.moveTo(x1, y1)
    c.lineTo(x2, y2)
    c.lineWidth = w
    c.strokeStyle = color
    c.lineCap = 'round'
    c.stroke()
  }

  /** 皺眉的小臉：兩隻眼睛、往內斜的眉毛、一點腮紅。s 是大小。 */
  function face(c, x, y, s = 1, opts = {}) {
    const ex = 7 * s
    for (const d of [-1, 1]) {
      ellipse(c, x + d * ex, y, 3.2 * s, 3.8 * s, INK, null)
      ellipse(c, x + d * ex + 1 * s, y - 1.3 * s, 1.1 * s, 1.1 * s, '#fff', null)
      if (!opts.calm) line(c, x + d * (ex + 4 * s), y - 7 * s, x + d * (ex - 3 * s), y - 4.6 * s, INK, 2 * s)
      ellipse(c, x + d * (ex + 3 * s), y + 5 * s, 3 * s, 1.8 * s, 'rgba(255,120,130,0.45)', null)
    }
    c.beginPath()
    if (opts.calm) c.arc(x, y + 4 * s, 2.6 * s, 0.1 * Math.PI, 0.9 * Math.PI)
    else c.arc(x, y + 7.5 * s, 2.8 * s, 1.15 * Math.PI, 1.85 * Math.PI)
    c.lineWidth = 2 * s
    c.strokeStyle = INK
    c.stroke()
  }

  /** 收藏品旁邊的小閃光。 */
  function sparkle(c, x, y, s = 1, color = '#fff6c0') {
    c.save()
    c.translate(x, y)
    c.scale(s, s)
    c.beginPath()
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 1.6 : 6
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    c.closePath()
    c.fillStyle = color
    c.fill()
    c.restore()
  }

  // ---------------------------------------------------------------- 敵人

  const ENEMY = {
    bird(c, [a, b], v) {
      const head = v === 'ibis' ? '#26262c' : v === 'collar' ? '#f6f3ec' : v === 'mask' ? '#3a2a20' : a
      // 尾巴
      if (v === 'tail') poly(c, [[-18, 6], [-46, 22], [-42, 30], [-14, 14]], shade(a, -0.1))
      else poly(c, [[-22, 6], [-38, 16], [-34, 22], [-18, 12]], shade(a, -0.15))
      // 腳
      line(c, -4, 26, -6, 38); line(c, 8, 26, 8, 38)
      // 身體
      ellipse(c, 0, 10, 24, 18, a)
      if (v === 'tail') ellipse(c, 4, 16, 14, 9, b, null)
      ellipse(c, -4, 10, 12, 9, shade(a, -0.18), INK, 2.5, -0.3)
      if (v === 'collar') ellipse(c, 12, -4, 13, 5, '#1e1e22', null)
      // 頭
      ellipse(c, 14, -12, 14, 13, head)
      if (v === 'crest') poly(c, [[8, -24], [12, -34], [16, -24]], a)
      if (v === 'mask') ellipse(c, 18, -12, 6, 5, '#f2c641', null)
      // 嘴
      if (v === 'ibis') {
        c.beginPath()
        c.moveTo(26, -12)
        c.quadraticCurveTo(42, -10, 46, 6)
        paint(c, null, b === '#26262c' ? '#26262c' : INK, 4)
      } else {
        poly(c, [[26, -14], [38, -10], [26, -7]], v === 'collar' ? '#2a2a2a' : b)
      }
      face(c, 15, -13, 0.62)
    },

    bag(c, [a, b], v) {
      c.beginPath()
      c.moveTo(-24, -14)
      c.bezierCurveTo(-30, 10, -26, 30, -4, 32)
      c.bezierCurveTo(18, 34, 30, 16, 24, -14)
      c.closePath()
      paint(c, a, b, 3)
      // 提把
      for (const d of [-1, 1]) {
        c.beginPath()
        c.ellipse(d * 14, -20, 8, 10, 0, Math.PI, 0)
        paint(c, null, b, 3)
      }
      // 皺摺
      line(c, -10, 0, -14, 22, shade(b, 0.2), 2)
      line(c, 12, 2, 14, 20, shade(b, 0.2), 2)
      if (v === 'jelly') for (let i = -2; i <= 2; i++) line(c, i * 8, 32, i * 8 + 3, 46, b, 2.5)
      face(c, 0, 8, 0.9)
    },

    net(c, [a, b], v) {
      const R = v === 'big' ? 40 : 34
      c.save()
      c.beginPath()
      c.ellipse(0, 0, R, R * 0.85, 0, 0, Math.PI * 2)
      c.clip()
      c.fillStyle = 'rgba(255,255,255,0.12)'
      c.fillRect(-50, -50, 100, 100)
      for (let i = -50; i <= 50; i += 10) {
        line(c, i, -50, i + 30, 50, a, 2)
        line(c, i + 30, -50, i, 50, a, 2)
      }
      c.restore()
      ellipse(c, 0, 0, R, R * 0.85, null, INK, 3)
      // 浮球
      for (const [x, y] of [[-R, 0], [R, 0], [0, -R * 0.85]]) ellipse(c, x, y, 5, 5, b === '#a9b1ba' ? '#e8503a' : b)
      ellipse(c, 0, 4, 15, 12, shade(a, 0.65), INK, 2)
      face(c, 0, 4, 0.7)
    },

    glass(c, [a, b]) {
      rrect(c, -26, -38, 52, 76, 4, a)
      for (let y = -26; y < 38; y += 13) line(c, -26, y, 26, y, shade(a, -0.25), 2)
      line(c, 0, -38, 0, 38, shade(a, -0.25), 2)
      poly(c, [[-20, -30], [-8, -30], [-22, -6], [-24, -16]], b, null)
      ellipse(c, 0, 6, 15, 12, shade(a, 0.5), INK, 2)
      face(c, 0, 6, 0.7)
    },

    tower(c, [a, b]) {
      c.save()
      c.globalAlpha = 0.55
      poly(c, [[0, -30], [-46, -48], [-46, -10]], b, null)
      poly(c, [[0, -30], [46, -48], [46, -10]], b, null)
      c.restore()
      rrect(c, -7, -22, 14, 64, 3, a)
      rrect(c, -18, 36, 36, 8, 3, shade(a, -0.2))
      ellipse(c, 0, -30, 16, 13, b)
      face(c, 0, -30, 0.65)
    },

    vine(c, [a, b], v) {
      const k = v === 'big' ? 1.15 : 1
      c.save()
      c.scale(k, k)
      for (const [x, y, r] of [[-26, 18, 0.6], [24, 14, -0.5], [-18, -22, -0.4], [22, -20, 0.5]]) {
        c.beginPath()
        c.moveTo(0, 6)
        c.quadraticCurveTo(x * 0.4, y * 1.2, x, y)
        paint(c, null, shade(a, -0.35), 3)
        ellipse(c, x, y, 11, 7, a, INK, 2.5, r)
        for (let i = 0; i < 3; i++) ellipse(c, x + (i - 1) * 4, y - 9, 2.2, 2.2, b, null)
      }
      // 捲鬚
      c.beginPath()
      c.arc(-34, -2, 6, 0, Math.PI * 1.6)
      paint(c, null, shade(a, -0.35), 2.5)
      ellipse(c, 0, 4, 18, 16, a)
      face(c, 0, 4, 0.8)
      c.restore()
    },

    trash(c, [a, b], v) {
      if (v === 'can') {
        rrect(c, -18, -30, 36, 60, 7, a)
        ellipse(c, 0, -30, 18, 5, '#c9ccd3')
        rrect(c, -18, -6, 36, 12, 0, b, null)
      } else if (v === 'cup') {
        poly(c, [[-22, -26], [22, -26], [16, 32], [-16, 32]], a)
        rrect(c, -24, -32, 48, 8, 3, b)
        line(c, 6, -32, 14, -46, '#e84a6a', 4)
      } else {
        rrect(c, -14, -18, 28, 52, 9, a)
        rrect(c, -7, -32, 14, 14, 3, a)
        rrect(c, -8, -38, 16, 7, 2, b)
        rrect(c, -14, -2, 28, 12, 0, b, null)
      }
      face(c, 0, 14, 0.75)
    },

    balloon(c, [a, b]) {
      c.beginPath()
      c.moveTo(0, 26)
      c.bezierCurveTo(-6, 34, 6, 40, -2, 48)
      paint(c, null, INK, 2)
      ellipse(c, 0, -6, 26, 30, a)
      poly(c, [[-4, 24], [4, 24], [0, 30]], shade(a, -0.15))
      ellipse(c, -10, -18, 5, 8, b, null, 0, -0.4)
      face(c, 0, -2, 0.85)
    },

    cloud(c, [a, b], v) {
      const k = v === 'big' ? 1.18 : 1
      c.save()
      c.scale(k, k)
      if (v === 'rain') for (let i = -2; i <= 2; i++) ellipse(c, i * 11, 30 + (i % 2) * 6, 3, 5, b, INK, 1.5)
      if (v === 'big') for (let i = -2; i <= 2; i++) poly(c, [[i * 12, 22], [i * 12 + 6, 34], [i * 12 - 2, 34]], b, INK, 1.5)
      c.beginPath()
      c.arc(-20, 6, 16, Math.PI * 0.5, Math.PI * 1.5)
      c.arc(-6, -10, 18, Math.PI, Math.PI * 1.85)
      c.arc(14, -6, 16, Math.PI * 1.25, Math.PI * 0.1)
      c.arc(22, 10, 12, Math.PI * 1.6, Math.PI * 0.5)
      c.closePath()
      paint(c, a)
      if (v === 'smog') for (let i = 0; i < 3; i++) line(c, -30 + i * 10, 28 + i * 4, 10 + i * 10, 28 + i * 4, b, 3)
      if (v === 'dots') for (const [x, y, col] of [[-18, 0, b], [18, -4, '#7ad0f0'], [-4, -16, '#ffd23d'], [10, 12, b]]) ellipse(c, x, y, 3, 3, col, null)
      if (v === 'gas') {
        c.fillStyle = INK
        c.font = 'bold 10px "Segoe UI", sans-serif'
        c.textAlign = 'center'
        c.fillText('CO₂', 0, 24)
      }
      face(c, 0, 2, 0.85)
      c.restore()
    },

    typhoon(c, [a, b]) {
      for (let k = 0; k < 3; k++) {
        c.beginPath()
        for (let i = 0; i <= 40; i++) {
          const t = i / 40
          const ang = t * Math.PI * 2.2 + (k * Math.PI * 2) / 3
          const r = 10 + t * 34
          const x = Math.cos(ang) * r
          const y = Math.sin(ang) * r * 0.85
          i ? c.lineTo(x, y) : c.moveTo(x, y)
        }
        paint(c, null, k % 2 ? a : shade(a, -0.2), 9)
      }
      ellipse(c, 0, 0, 16, 14, b)
      face(c, 0, 1, 0.7)
    },

    heat(c, [a, b], v) {
      if (v === 'sea') {
        // 白化的珊瑚 + 熱浪
        for (const x of [-22, 0, 22]) {
          c.beginPath()
          c.moveTo(x, 40)
          c.lineTo(x, 18)
          c.moveTo(x, 26); c.lineTo(x - 8, 14)
          c.moveTo(x, 24); c.lineTo(x + 8, 12)
          paint(c, null, b, 6)
        }
        c.beginPath()
        c.moveTo(-46, 40)
        for (let x = -46; x <= 46; x += 12) c.quadraticCurveTo(x + 6, 34, x + 12, 40)
        paint(c, null, '#6fb8e0', 3)
      }
      const cy = v === 'sea' ? -12 : 0
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2
        poly(c, [[Math.cos(ang - 0.18) * 24, cy + Math.sin(ang - 0.18) * 24], [Math.cos(ang) * 40, cy + Math.sin(ang) * 40], [Math.cos(ang + 0.18) * 24, cy + Math.sin(ang + 0.18) * 24]], i % 2 ? b : a, INK, 2)
      }
      ellipse(c, 0, cy, 25, 25, a)
      face(c, 0, cy + 2, 0.95)
    },

    ant(c, [a, b], v) {
      for (const x of [-12, 0, 12]) {
        line(c, x, 4, x - 8, 26); line(c, x, 4, x + 8, 26)
      }
      if (v === 'queen') {
        ellipse(c, -6, -14, 14, 8, 'rgba(230,240,255,0.8)', INK, 2, -0.5)
        ellipse(c, 6, -14, 14, 8, 'rgba(230,240,255,0.8)', INK, 2, 0.5)
      }
      ellipse(c, -24, 6, v === 'queen' ? 18 : 14, v === 'queen' ? 14 : 11, a)
      ellipse(c, -2, 4, 9, 8, shade(a, -0.1))
      ellipse(c, 18, -2, 14, 13, a)
      line(c, 22, -14, 30, -28, INK, 2.5); line(c, 14, -14, 12, -30, INK, 2.5)
      if (v === 'queen') poly(c, [[8, -14], [10, -26], [15, -18], [19, -28], [23, -18], [28, -26], [28, -12]], b)
      face(c, 19, -2, 0.6)
    },

    snail(c, [a, b], v) {
      if (v === 'eggs') for (const [x, y] of [[-34, 26], [-28, 30], [-38, 32], [-31, 35], [-25, 24]]) ellipse(c, x, y, 3.4, 3.4, b, INK, 1)
      c.beginPath()
      c.moveTo(-28, 30)
      c.quadraticCurveTo(10, 24, 34, 30)
      c.quadraticCurveTo(40, 20, 30, 8)
      c.lineTo(20, 22)
      c.closePath()
      paint(c, v === 'eggs' ? '#c9b48a' : b)
      line(c, 30, 8, 36, -6, INK, 2.5); line(c, 26, 10, 26, -4, INK, 2.5)
      ellipse(c, -2, 2, 26, 24, a)
      c.beginPath()
      for (let i = 0; i <= 30; i++) {
        const t = i / 30
        const ang = t * Math.PI * 3.5
        const r = 22 * (1 - t)
        const x = -2 + Math.cos(ang) * r
        const y = 2 + Math.sin(ang) * r
        i ? c.lineTo(x, y) : c.moveTo(x, y)
      }
      paint(c, null, shade(a, -0.35), 2.5)
      if (v === 'stripe') for (let i = -1; i <= 1; i++) line(c, -14 + i * 10, -16, -6 + i * 10, 20, shade(a, 0.4), 2)
      face(c, 30, 20, 0.5)
    },

    frog(c, [a, b], v) {
      const round = v === 'round'
      ellipse(c, -24, 28, 12, 6, shade(a, -0.1))
      ellipse(c, 24, 28, 12, 6, shade(a, -0.1))
      ellipse(c, 0, 10, round ? 30 : 26, round ? 24 : 20, a)
      if (round) {
        c.beginPath()
        c.moveTo(-26, 2); c.quadraticCurveTo(0, -6, 26, 2)
        paint(c, null, b, 4)
      }
      for (const d of [-1, 1]) ellipse(c, d * 14, -10, 9, 9, a)
      if (v === 'tree') for (const [x, y] of [[-12, 12], [10, 18], [2, 6]]) ellipse(c, x, y, 3, 2, b, null)
      ellipse(c, 0, 18, 16, 8, shade(a, 0.35), null)
      face(c, 0, -8, 0.85)
    },

    lizard(c, [a, b], v) {
      c.beginPath()
      c.moveTo(-14, 10)
      c.bezierCurveTo(-36, 12, -44, 30, -30, 34)
      paint(c, null, a, 8)
      for (const [x, d] of [[-10, 1], [12, 1]]) {
        line(c, x, 12, x - 6, 28, a, 5)
        line(c, x, 12, x + 6 * d, 26, a, 5)
      }
      ellipse(c, 0, 8, 22, 11, a)
      if (v === 'spikes') for (let x = -16; x <= 14; x += 6) poly(c, [[x, -1], [x + 3, -9], [x + 6, -1]], b, INK, 1.5)
      if (v === 'stripe') for (const y of [4, 10]) line(c, -16, y, 16, y, b, 2)
      ellipse(c, 24, -2, 14, 11, a)
      if (v === 'dew') ellipse(c, 20, 10, 6, 7, '#ff7a4a')
      if (v === 'spikes') ellipse(c, 22, 10, 5, 6, shade(a, 0.3))
      face(c, 26, -3, 0.55)
    },

    trap(c, [a, b]) {
      rrect(c, -30, 22, 60, 10, 4, shade(a, -0.2))
      for (const d of [-1, 1]) {
        c.beginPath()
        c.arc(0, 22, 30, d < 0 ? Math.PI : 1.5 * Math.PI, d < 0 ? 1.5 * Math.PI : 2 * Math.PI)
        paint(c, null, a, 6)
      }
      for (let i = 0; i < 9; i++) {
        const ang = Math.PI + (i / 8) * Math.PI
        const x = Math.cos(ang) * 30
        const y = 22 + Math.sin(ang) * 30
        poly(c, [[x * 0.96, y], [x * 0.78, 22 + Math.sin(ang) * 22], [x * 0.9 + 3, y + 2]], b, INK, 1.5)
      }
      ellipse(c, 0, 22, 10, 8, b)
      face(c, 0, 20, 0.5)
    },

    tree(c, [a, b]) {
      rrect(c, -5, -2, 10, 42, 3, '#8a5a3a')
      for (const [x, y] of [[-22, -12], [18, -16], [0, -30], [-10, 2], [14, 0]]) {
        for (let i = -3; i <= 3; i++) ellipse(c, x + i * 3.2, y + (i % 2) * 2, 2.4, 4.4, a, INK, 1, 0.4)
      }
      for (const x of [-26, 26]) rrect(c, x - 3, 4, 6, 20, 3, '#9a6a3a', INK, 1.5)
      ellipse(c, 0, -6, 12, 4, b, null)
      ellipse(c, 0, 16, 12, 10, shade(a, 0.4), INK, 2)
      face(c, 0, 16, 0.55)
    },

    saw(c, [a, b]) {
      rrect(c, 2, -12, 46, 22, 10, b)
      for (let x = 6; x < 46; x += 6) poly(c, [[x, -12], [x + 3, -17], [x + 6, -12]], '#e6e9ee', INK, 1.2)
      rrect(c, -36, -22, 42, 40, 10, a)
      c.beginPath()
      c.arc(-16, -24, 12, Math.PI, 0)
      paint(c, null, INK, 4)
      face(c, -15, -2, 0.75)
    },

    battery(c, [a, b]) {
      rrect(c, -18, -30, 36, 64, 6, a)
      rrect(c, -18, -30, 36, 18, 6, b)
      rrect(c, -6, -38, 12, 8, 2, '#c9ccd3')
      c.fillStyle = INK
      c.font = 'bold 14px "Segoe UI", sans-serif'
      c.textAlign = 'center'
      c.fillText('+', 0, -16)
      ellipse(c, 20, 38, 8, 4, '#7ac04a', INK, 2)
      face(c, 0, 10, 0.75)
    },

    sludge(c, [a, b], v) {
      if (v === 'pipe') {
        rrect(c, -48, -30, 30, 16, 4, '#8a909a')
        c.beginPath()
        c.moveTo(-20, -22)
        c.quadraticCurveTo(-8, -20, -6, 0)
        paint(c, null, b, 7)
      }
      c.beginPath()
      c.moveTo(-34, 30)
      c.bezierCurveTo(-40, -6, -18, -20, 0, -18)
      c.bezierCurveTo(22, -20, 40, -6, 34, 30)
      c.closePath()
      paint(c, a)
      for (const x of [-22, 4, 24]) ellipse(c, x, 32, 4, 7, a, INK, 2)
      ellipse(c, -14, -6, 5, 4, b, null)
      ellipse(c, 16, 2, 4, 3, b, null)
      if (v === 'water') {
        c.beginPath()
        c.moveTo(-30, 18); c.quadraticCurveTo(0, 10, 30, 18)
        paint(c, null, b, 2)
      }
      face(c, 0, 8, 0.9)
    },

    pump(c, [a, b]) {
      rrect(c, -8, -10, 40, 14, 4, '#8a909a')
      ellipse(c, 34, 12, 5, 7, b, INK, 2)
      rrect(c, -30, -26, 26, 60, 6, a)
      line(c, -17, -26, -17, -40, INK, 4)
      line(c, -30, -40, -4, -40, INK, 5)
      face(c, -17, 2, 0.7)
    },

    barrel(c, [a, b]) {
      rrect(c, -22, -32, 44, 66, 8, a)
      for (const y of [-18, 18]) line(c, -22, y, 22, y, shade(a, -0.3), 3)
      poly(c, [[0, -14], [12, 6], [-12, 6]], b, INK, 2)
      ellipse(c, 0, 0, 2, 2, INK, null)
      ellipse(c, 26, 34, 9, 4, '#9ab040', INK, 2)
      face(c, 0, 22, 0.6)
    },

    hole(c, [a, b]) {
      ellipse(c, 0, 14, 44, 18, shade(a, 0.3))
      ellipse(c, 0, 16, 30, 11, b)
      for (const [x1, y1, x2, y2] of [[-44, 10, -34, -6], [44, 12, 32, -10], [-10, -2, -16, -20]]) line(c, x1, y1, x2, y2, INK, 2.5)
      ellipse(c, 0, -10, 15, 13, a)
      face(c, 0, -10, 0.7)
    },

    drop(c, [a, b], v) {
      c.beginPath()
      c.moveTo(0, -34)
      c.bezierCurveTo(14, -12, 26, 2, 26, 14)
      c.arc(0, 14, 26, 0, Math.PI)
      c.bezierCurveTo(-26, 2, -14, -12, 0, -34)
      paint(c, a)
      ellipse(c, -10, 4, 5, 8, b, null, 0, 0.4)
      if (v === 'toxic') {
        for (const [x, y] of [[-30, -20], [30, -14], [34, 26]]) ellipse(c, x, y, 4, 4, b, INK, 1.5)
        face(c, 0, 16, 0.9)
      } else {
        sparkle(c, 22, -22, 0.9)
      }
    },

    thermo(c, [a, b]) {
      rrect(c, -9, -40, 18, 60, 9, b)
      rrect(c, -4, -14, 8, 34, 4, a, null)
      ellipse(c, 0, 26, 16, 16, a)
      for (let y = -32; y < 10; y += 8) line(c, 9, y, 14, y, INK, 2)
      face(c, 0, 26, 0.6)
    },

    mud(c, [a, b]) {
      for (const [x, y, r] of [[-32, -14, 5], [34, -10, 6], [-26, 30, 4], [30, 28, 5]]) ellipse(c, x, y, r, r, b, INK, 1.5)
      c.beginPath()
      c.moveTo(-34, 24)
      c.bezierCurveTo(-44, -2, -20, -26, 0, -20)
      c.bezierCurveTo(26, -26, 42, 0, 32, 24)
      c.quadraticCurveTo(0, 34, -34, 24)
      paint(c, a)
      ellipse(c, -8, -8, 6, 3, shade(a, 0.3), null)
      face(c, 0, 6, 0.9)
    },

    dam(c, [a, b]) {
      c.beginPath()
      c.moveTo(-46, 36); c.quadraticCurveTo(-30, 30, -18, 36)
      paint(c, null, '#6fb8e0', 3)
      poly(c, [[-18, 38], [-12, -26], [32, -26], [40, 38]], a)
      for (let y = -12; y < 36; y += 12) line(c, -14, y, 36, y, b, 2)
      rrect(c, 34, 24, 14, 14, 2, '#6fb8e0', INK, 2)
      face(c, 10, 4, 0.9)
    },

    fish(c, [a, b], v) {
      poly(c, [[-26, 0], [-44, -16], [-40, 0], [-44, 16]], shade(a, -0.15))
      ellipse(c, 0, 0, 30, 18, a)
      poly(c, [[-6, -16], [6, -28], [12, -15]], shade(a, -0.15))
      ellipse(c, 4, 6, 18, 8, b, null)
      if (v === 'pleco') {
        for (const [x, y] of [[-14, -6], [-4, -10], [8, -6], [-10, 4], [16, -2]]) ellipse(c, x, y, 2.2, 2.2, b, null)
        ellipse(c, 28, 8, 5, 4, shade(a, -0.3), INK, 2)
      }
      face(c, 16, -2, 0.62)
    },

    crayfish(c, [a, b]) {
      for (let i = 0; i < 3; i++) ellipse(c, -16 - i * 10, 8, 8 - i, 9 - i, shade(a, -0.05 * i))
      poly(c, [[-42, 8], [-50, 0], [-50, 16]], shade(a, -0.2))
      ellipse(c, 8, 4, 18, 13, a)
      for (const d of [-1, 1]) {
        line(c, 18, d * 6, 30, d * 18, a, 6)
        ellipse(c, 34, d * 22, 10, 7, a, INK, 2.5, d * 0.5)
        line(c, 38, d * 22, 44, d * 22, INK, 2)
      }
      line(c, 20, -6, 46, -30, INK, 1.5)
      face(c, 10, 2, 0.6)
    },

    noise(c, [a, b]) {
      for (const r of [22, 32, 42]) {
        c.beginPath()
        c.arc(4, 0, r, -0.6, 0.6)
        paint(c, null, b, 3)
      }
      poly(c, [[-34, -10], [-18, -10], [0, -26], [0, 26], [-18, 10], [-34, 10]], a)
      face(c, -12, 0, 0.55, { calm: false })
    },

    starfish(c, [a, b]) {
      c.beginPath()
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 16 : 42
        const ang = (i / 10) * Math.PI * 2 - Math.PI / 2
        c.lineTo(Math.cos(ang) * r, Math.sin(ang) * r)
      }
      c.closePath()
      paint(c, a)
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2 - Math.PI / 2
        for (const r of [22, 32]) ellipse(c, Math.cos(ang) * r, Math.sin(ang) * r, 2.5, 2.5, b, null)
      }
      face(c, 0, 0, 0.7)
    },

    bottle(c, [a, b]) {
      rrect(c, -18, -24, 36, 58, 10, a)
      rrect(c, -10, -36, 20, 14, 3, b)
      rrect(c, -14, -8, 28, 14, 3, b, null)
      c.fillStyle = INK
      c.font = 'bold 9px "Segoe UI", sans-serif'
      c.textAlign = 'center'
      c.fillText('SPF', 0, 2)
      face(c, 0, 18, 0.7)
    },

    straw(c, [a, b]) {
      c.save()
      c.rotate(-0.25)
      rrect(c, -8, -10, 16, 50, 4, b)
      for (let y = -6; y < 40; y += 10) rrect(c, -8, y, 16, 5, 0, a, null)
      c.beginPath()
      c.moveTo(0, -10); c.quadraticCurveTo(0, -30, 20, -36)
      paint(c, null, a, 10)
      c.restore()
      ellipse(c, 4, 16, 13, 11, shade(a, 0.6), INK, 2)
      face(c, 4, 16, 0.6)
    },

    particles(c, [a, b]) {
      ellipse(c, 0, 0, 34, 32, 'rgba(200,230,255,0.35)', INK, 2.5)
      const cols = [a, b, '#ffd23d', '#8ad04a']
      for (let i = 0; i < 14; i++) {
        const ang = i * 2.4
        const r = 12 + (i % 4) * 5
        ellipse(c, Math.cos(ang) * r, Math.sin(ang) * r, 2.8, 2.8, cols[i % 4], INK, 1)
      }
      face(c, 0, 2, 0.7)
    },

    trawl(c, [a, b]) {
      poly(c, [[-40, -24], [-40, 24], [30, 6], [30, -6]], 'rgba(255,255,255,0.15)', a, 3)
      for (let x = -32; x < 30; x += 9) line(c, x, -22 + (x + 40) * 0.25, x, 22 - (x + 40) * 0.25, a, 1.5)
      for (const y of [-24, 24]) ellipse(c, -40, y, 6, 6, b)
      line(c, 30, 0, 48, 0, INK, 2.5)
      ellipse(c, -10, 0, 13, 11, shade(a, 0.6), INK, 2)
      face(c, -10, 0, 0.6)
    },

    garbage(c, [a, b]) {
      c.beginPath()
      c.moveTo(-48, 30)
      for (let x = -48; x <= 48; x += 12) c.quadraticCurveTo(x + 6, 24, x + 12, 30)
      paint(c, null, '#6fb8e0', 3)
      rrect(c, -36, -6, 20, 28, 4, '#9fd0e8')
      rrect(c, 12, -10, 24, 30, 3, '#f2f2f2')
      poly(c, [[-14, 24], [-6, -20], [10, -14], [8, 24]], a)
      ellipse(c, 24, -16, 8, 6, b)
      face(c, 1, 4, 0.75)
    },
  }

  // ---------------------------------------------------------------- 收藏品

  const TREASURE = {
    grain(c, [a, b]) {
      c.beginPath()
      c.moveTo(-6, 40); c.quadraticCurveTo(-2, 0, 14, -34)
      paint(c, null, '#8a9a3a', 3)
      for (let i = 0; i < 7; i++) {
        const t = i / 7
        const x = -4 + t * 16
        const y = 20 - t * 52
        ellipse(c, x - 6, y, 5, 8, a, INK, 2, -0.6)
        ellipse(c, x + 6, y + 2, 5, 8, a, INK, 2, 0.6)
      }
      ellipse(c, -18, 34, 12, 4, b, null)
    },

    feather(c, [a, b], v) {
      const long = v === 'long' || v === 'longstripe'
      const h = long ? 44 : v === 'big' ? 40 : 34
      const w = v === 'big' ? 18 : 13
      c.save()
      c.rotate(0.45)
      c.beginPath()
      c.moveTo(0, h)
      c.bezierCurveTo(-w * 1.6, h * 0.3, -w, -h * 0.7, 0, -h)
      c.bezierCurveTo(w, -h * 0.7, w * 1.6, h * 0.3, 0, h)
      paint(c, a)
      if (v === 'stripe' || v === 'longstripe') {
        c.save()
        c.clip()
        for (let y = -h; y < h; y += 9) line(c, -20, y, 20, y + 4, b, 3)
        c.restore()
      } else if (v === 'long') {
        ellipse(c, 0, -h + 10, w * 0.6, 9, b, null)
      } else {
        c.save()
        c.clip()
        ellipse(c, w * 0.5, 0, w * 0.7, h, b, null)
        c.restore()
      }
      line(c, 0, h + 6, 0, -h + 4, INK, 2.5)
      c.restore()
      sparkle(c, 26, -26, 0.9)
    },

    ring(c, [a, b]) {
      ellipse(c, 0, 6, 26, 14, null, INK, 12)
      ellipse(c, 0, 6, 26, 14, null, a, 7)
      rrect(c, -10, 10, 20, 10, 3, b, INK, 2)
      c.fillStyle = INK
      c.font = 'bold 8px "Segoe UI", sans-serif'
      c.textAlign = 'center'
      c.fillText('A01', 0, 18)
      sparkle(c, 24, -16)
    },

    lantern(c, [a, b]) {
      line(c, 0, -40, 0, -26, '#7a5a3a', 3)
      for (const [x, y] of [[0, 0], [-24, 16], [22, 18]]) {
        c.beginPath()
        c.moveTo(x, y - 20)
        c.bezierCurveTo(x + 18, y - 14, x + 16, y + 10, x, y + 18)
        c.bezierCurveTo(x - 16, y + 10, x - 18, y - 14, x, y - 20)
        paint(c, x ? b : a)
        line(c, x, y - 18, x, y + 16, shade(a, -0.3), 1.5)
      }
      sparkle(c, 26, -24)
    },

    pupa(c, [a, b]) {
      line(c, 0, -42, 0, -30, INK, 3)
      c.beginPath()
      c.moveTo(0, -30)
      c.bezierCurveTo(22, -26, 22, 20, 0, 36)
      c.bezierCurveTo(-22, 20, -22, -26, 0, -30)
      paint(c, a)
      ellipse(c, -6, -6, 5, 14, '#ffffff', null, 0, 0.2)
      for (const y of [-8, 4, 16]) line(c, -12, y, 12, y, b, 2)
      ellipse(c, 6, 10, 3, 3, '#f2c641', null)
      sparkle(c, 24, -20)
      sparkle(c, -24, 14, 0.7)
    },

    drop(c, art) { ENEMY.drop(c, art.c, art.v) },

    snow(c, [a, b]) {
      for (let i = 0; i < 6; i++) {
        c.save()
        c.rotate((i / 6) * Math.PI * 2)
        line(c, 0, 0, 0, -34, INK, 7)
        line(c, 0, 0, 0, -34, a, 4)
        line(c, 0, -20, -9, -28, a, 3)
        line(c, 0, -20, 9, -28, a, 3)
        c.restore()
      }
      ellipse(c, 0, 0, 8, 8, b)
    },

    tracker(c, [a, b]) {
      line(c, 10, -20, 24, -40, INK, 3)
      ellipse(c, 24, -40, 3, 3, b, null)
      rrect(c, -24, -20, 48, 34, 8, a)
      ellipse(c, -10, -4, 5, 5, b, null)
      rrect(c, 2, -8, 16, 8, 2, shade(a, 0.4), null)
      line(c, -28, 18, 28, 18, '#c9a35a', 4)
      sparkle(c, -28, -28)
    },

    potato(c, [a, b]) {
      c.beginPath()
      c.moveTo(-34, 6)
      c.bezierCurveTo(-30, -24, 30, -30, 36, -4)
      c.bezierCurveTo(40, 22, -30, 34, -34, 6)
      paint(c, a)
      for (const [x, y] of [[-14, -6], [8, -12], [18, 8], [-4, 10]]) ellipse(c, x, y, 2, 1.4, shade(a, -0.35), null)
      ellipse(c, 34, -4, 4, 6, b, INK, 1.5)
      sparkle(c, -26, -24)
    },

    cicada(c, [a, b]) {
      ellipse(c, 0, 8, 16, 24, a)
      ellipse(c, 0, -20, 14, 10, a)
      for (const d of [-1, 1]) {
        ellipse(c, d * 9, -22, 4, 4, shade(a, 0.4), INK, 1.5)
        line(c, d * 12, 0, d * 26, -6, b, 3)
        line(c, d * 14, 10, d * 28, 18, b, 3)
        line(c, d * 12, 20, d * 22, 34, b, 3)
      }
      line(c, 0, -10, 0, 28, shade(a, -0.3), 2)
      sparkle(c, 26, -26)
    },

    pit(c, [a, b]) {
      ellipse(c, 0, 10, 42, 22, a)
      ellipse(c, 0, 12, 28, 13, shade(a, -0.15), null)
      ellipse(c, 0, 14, 14, 6, b, null)
      for (const d of [-1, 1]) line(c, d * 4, 12, d * 10, 6, INK, 2)
      for (let i = 0; i < 10; i++) ellipse(c, -36 + i * 8, 26 + (i % 2) * 3, 1.5, 1.5, shade(a, -0.3), null)
      sparkle(c, 28, -18)
    },

    clover(c, [a, b]) {
      c.beginPath()
      c.moveTo(0, 4); c.quadraticCurveTo(-4, 26, 6, 42)
      paint(c, null, shade(a, -0.3), 3)
      for (let i = 0; i < 4; i++) {
        c.save()
        c.rotate((i / 4) * Math.PI * 2 + Math.PI / 4)
        c.beginPath()
        c.moveTo(0, 0)
        c.bezierCurveTo(-18, -10, -16, -30, -2, -26)
        c.bezierCurveTo(0, -30, 18, -30, 16, -16)
        c.bezierCurveTo(14, -6, 4, -2, 0, 0)
        paint(c, a)
        c.restore()
      }
      ellipse(c, 0, 0, 3, 3, b, null)
      sparkle(c, 28, -28)
    },

    acorn(c, [a, b]) {
      ellipse(c, 0, 10, 18, 22, a)
      ellipse(c, -6, 4, 4, 9, shade(a, 0.3), null)
      c.beginPath()
      c.ellipse(0, -10, 21, 13, 0, Math.PI, 0)
      c.closePath()
      paint(c, b)
      for (let x = -14; x <= 14; x += 7) line(c, x, -18, x + 3, -12, shade(b, -0.3), 1.5)
      line(c, 0, -22, 2, -32, INK, 3)
      sparkle(c, 24, -24)
    },

    beetle(c, [a, b], v) {
      if (v === 'arms') {
        for (const d of [-1, 1]) {
          c.beginPath()
          c.moveTo(d * 12, -10); c.quadraticCurveTo(d * 40, -18, d * 42, -40)
          paint(c, null, INK, 4)
        }
      }
      for (const d of [-1, 1]) {
        line(c, d * 12, 4, d * 26, 12); line(c, d * 12, 16, d * 24, 28)
        if (v !== 'arms') line(c, d * 10, -8, d * 24, -12)
      }
      ellipse(c, 0, 10, 18, 22, a)
      line(c, 0, -8, 0, 32, shade(a, -0.4), 2)
      ellipse(c, -6, 4, 4, 10, b, null)
      ellipse(c, 0, -16, 11, 9, shade(a, -0.15))
      if (v === 'stag') {
        for (const d of [-1, 1]) {
          c.beginPath()
          c.moveTo(d * 5, -22); c.quadraticCurveTo(d * 18, -36, d * 4, -44)
          paint(c, null, shade(a, -0.2), 5)
        }
      }
      sparkle(c, 30, -26)
    },

    bark(c, [a, b]) {
      rrect(c, -26, -40, 52, 80, 10, a)
      for (const x of [-16, -4, 12]) line(c, x, -34, x + 2, 34, shade(a, -0.25), 2)
      for (let i = 0; i < 4; i++) line(c, -14 + i * 8, -16, -6 + i * 8, 14, b, 3.5)
      sparkle(c, 28, -30)
    },

    bamboo(c, [a, b]) {
      c.beginPath()
      c.moveTo(-18, 38)
      c.quadraticCurveTo(-22, 0, 0, -40)
      c.quadraticCurveTo(22, 0, 18, 38)
      c.closePath()
      paint(c, a)
      for (let i = 0; i < 4; i++) {
        c.beginPath()
        c.moveTo(-18 + i * 3, 30 - i * 16)
        c.quadraticCurveTo(0, 22 - i * 16, 18 - i * 3, 30 - i * 16)
        paint(c, null, b, 3)
      }
      rrect(c, -20, 34, 40, 6, 3, '#c9a35a')
      sparkle(c, 26, -26)
    },

    fig(c, [a, b]) {
      c.beginPath()
      c.moveTo(0, -34)
      c.bezierCurveTo(26, -28, 30, 28, 0, 34)
      c.bezierCurveTo(-30, 28, -26, -28, 0, -34)
      paint(c, a)
      c.save()
      c.beginPath()
      c.ellipse(0, 4, 16, 24, 0, -Math.PI / 2, Math.PI / 2)
      c.lineTo(0, -20)
      c.closePath()
      c.fillStyle = b
      c.fill()
      c.restore()
      for (let i = 0; i < 8; i++) ellipse(c, 4 + (i % 2) * 6, -12 + i * 4, 1.6, 1.6, '#7a5a2a', null)
      for (const [x, y] of [[-12, -8], [-8, 10], [-14, 4]]) ellipse(c, x, y, 1.5, 1.5, shade(a, 0.4), null)
      sparkle(c, 26, -26)
    },

    jade(c, [a, b]) {
      c.beginPath()
      c.moveTo(-28, -6)
      c.lineTo(-10, -30); c.lineTo(20, -26); c.lineTo(32, 2); c.lineTo(14, 30); c.lineTo(-20, 26)
      c.closePath()
      paint(c, a)
      poly(c, [[-14, -20], [8, -18], [-4, -4]], b, null)
      ellipse(c, 12, 10, 6, 4, shade(a, -0.2), null)
      sparkle(c, 30, -28)
      sparkle(c, -30, 20, 0.6)
    },

    cone(c, [a, b]) {
      ellipse(c, 0, 4, 22, 28, a)
      for (let r = 0; r < 4; r++) {
        for (let i = 0; i < 3; i++) {
          const x = -12 + i * 12
          const y = -16 + r * 12
          c.beginPath()
          c.arc(x, y, 6, 0, Math.PI)
          paint(c, null, b, 2.5)
        }
      }
      line(c, 0, -24, 4, -38, '#5a7a2a', 3)
      sparkle(c, 26, -26)
    },

    coal(c, [a, b]) {
      poly(c, [[-30, 18], [-22, -14], [4, -26], [30, -8], [26, 22], [-4, 30]], a)
      poly(c, [[-14, -8], [2, -16], [10, -2], [-6, 4]], b, null)
      poly(c, [[8, 10], [20, 4], [18, 16]], b, null)
      sparkle(c, 28, -26, 0.8, '#ffffff')
    },

    crystal(c, [a, b]) {
      for (const [x, h, r] of [[-16, 30, -0.3], [0, 42, 0], [16, 28, 0.3]]) {
        c.save()
        c.translate(x, 26)
        c.rotate(r)
        poly(c, [[-8, 0], [-8, -h + 10], [0, -h], [8, -h + 10], [8, 0]], a)
        line(c, 0, -h, 0, 0, b, 2)
        c.restore()
      }
      rrect(c, -30, 24, 60, 10, 5, '#b8a890')
      sparkle(c, 28, -28)
    },

    gold(c, [a, b]) {
      for (const [x, y, r] of [[-14, 10, 14], [12, 14, 11], [0, -8, 13], [22, -8, 7], [-24, -10, 6]]) {
        c.beginPath()
        c.moveTo(x - r, y)
        c.lineTo(x - r * 0.4, y - r)
        c.lineTo(x + r * 0.6, y - r * 0.8)
        c.lineTo(x + r, y + r * 0.2)
        c.lineTo(x + r * 0.2, y + r)
        c.lineTo(x - r * 0.7, y + r * 0.7)
        c.closePath()
        paint(c, a)
        ellipse(c, x - r * 0.3, y - r * 0.3, r * 0.25, r * 0.18, b, null)
      }
      sparkle(c, 28, -28)
      sparkle(c, -30, 22, 0.7)
    },

    mineral(c, [a, b]) {
      rrect(c, -32, 4, 64, 26, 10, b)
      for (let i = 0; i < 9; i++) {
        const x = -24 + (i % 5) * 12
        const y = i < 5 ? 0 : -14
        poly(c, [[x - 5, y + 8], [x, y - 8], [x + 5, y + 8]], a, INK, 1.8)
      }
      sparkle(c, 28, -24)
    },

    rock(c, [a, b], v) {
      if (v === 'round') {
        ellipse(c, 0, 6, 30, 22, a)
        ellipse(c, -10, -2, 9, 5, b, null, 0, -0.3)
      } else {
        poly(c, [[-34, 26], [-26, -12], [-4, -26], [24, -18], [34, 26]], a)
        if (v === 'gully') for (const x of [-16, -2, 12]) line(c, x, -12, x + 4, 24, b, 2.5)
        if (v === 'glacier') {
          line(c, -24, -4, 20, -14, b, 2)
          line(c, -20, 8, 26, -2, b, 2)
          line(c, -14, 18, 28, 10, b, 2)
          poly(c, [[-26, -12], [-4, -26], [24, -18], [10, -14], [-8, -18]], '#ffffff', null)
        }
      }
      sparkle(c, 30, -26)
    },

    fossil(c, [a, b], v) {
      rrect(c, -40, -30, 80, 62, 12, '#c9b48a')
      c.save()
      if (v === 'croc') {
        ellipse(c, -6, 0, 26, 9, a, INK, 2.5)
        poly(c, [[18, -4], [38, -2], [38, 4], [18, 6]], a, INK, 2.5)
        for (let x = 20; x < 38; x += 4) line(c, x, 6, x, 9, INK, 1.5)
        for (let i = 0; i < 6; i++) line(c, -28 + i * 8, -8, -26 + i * 8, 8, b, 2)
        line(c, -30, 0, -38, 10, a, 4)
      } else if (v === 'rhino') {
        ellipse(c, 0, 4, 22, 16, a, INK, 2.5)
        poly(c, [[-18, -6], [-30, -20], [-14, -12]], a, INK, 2)
        poly(c, [[-4, -8], [-10, -22], [2, -12]], a, INK, 2)
        ellipse(c, 6, 0, 5, 4, b, null)
        for (let x = -8; x < 20; x += 5) line(c, x, 14, x, 19, INK, 2)
      } else if (v === 'tooth') {
        rrect(c, -24, -16, 48, 32, 10, a, INK, 2.5)
        for (let x = -18; x <= 18; x += 6) line(c, x, -12, x, 12, b, 2.5)
      } else {
        c.beginPath()
        c.moveTo(-28, -10)
        c.quadraticCurveTo(-26, 22, 0, 22)
        c.quadraticCurveTo(26, 22, 28, -10)
        paint(c, null, a, 10)
        c.beginPath()
        c.moveTo(-28, -10)
        c.quadraticCurveTo(-26, 22, 0, 22)
        c.quadraticCurveTo(26, 22, 28, -10)
        paint(c, null, INK, 1.5)
        for (let i = 0; i < 6; i++) ellipse(c, -16 + i * 6.4, 12 - Math.abs(i - 2.5) * 3, 2.6, 3.4, '#fffaf0', INK, 1.2)
      }
      c.restore()
      sparkle(c, 34, -32)
    },

    larva(c, [a, b]) {
      for (let i = 0; i < 5; i++) ellipse(c, -16 + i * 8, 8 - i * 2, 9 - i * 0.6, 8 - i * 0.6, i % 2 ? a : b)
      ellipse(c, 24, -2, 8, 7, a)
      for (const d of [-1, 1]) line(c, 28, -6, 38, -14 + d * 6, INK, 2)
      line(c, -24, 10, -38, 4, INK, 2); line(c, -24, 10, -38, 16, INK, 2)
      sparkle(c, 26, -26)
    },

    scale(c, [a, b]) {
      c.beginPath()
      c.moveTo(-26, 20)
      c.quadraticCurveTo(-30, -30, 0, -32)
      c.quadraticCurveTo(30, -30, 26, 20)
      c.quadraticCurveTo(0, 32, -26, 20)
      paint(c, a)
      for (const r of [10, 18]) {
        c.beginPath()
        c.arc(0, 18, r, Math.PI * 1.1, Math.PI * 1.9)
        paint(c, null, b, 2)
      }
      ellipse(c, -10, -12, 5, 9, '#ffffff', null, 0, -0.3)
      sparkle(c, 28, -28)
    },

    clam(c, [a, b], v) {
      const k = v === 'giant' ? 1.15 : 1
      c.save()
      c.scale(k, k)
      c.beginPath()
      c.moveTo(-34, 10)
      c.quadraticCurveTo(-30, -28, 0, -28)
      c.quadraticCurveTo(30, -28, 34, 10)
      c.quadraticCurveTo(0, 26, -34, 10)
      paint(c, a)
      if (v === 'giant') {
        c.beginPath()
        for (let x = -34; x <= 34; x += 8.5) c.lineTo(x, 8 + (Math.round(x / 8.5) % 2 ? 6 : -2))
        paint(c, null, b, 4)
        ellipse(c, 0, 10, 26, 6, '#5aa0c8', null)
      }
      for (let i = -2; i <= 2; i++) line(c, 0, 18, i * 13, -22, shade(a, -0.25), 2)
      c.restore()
      sparkle(c, 28, -28)
    },

    sprout(c, [a, b]) {
      rrect(c, -4, -30, 8, 64, 4, a)
      rrect(c, -4, 18, 8, 16, 4, b, null)
      for (const d of [-1, 1]) ellipse(c, d * 10, -30, 10, 5, '#8ac04a', INK, 2, d * 0.5)
      sparkle(c, 22, -26)
    },

    mudskipper(c, [a, b]) {
      ellipse(c, -40, 22, 8, 4, '#9a8a6a', null)
      ellipse(c, 0, 10, 30, 13, a)
      poly(c, [[-26, 8], [-42, -2], [-40, 18]], shade(a, -0.15))
      for (let x = -14; x < 14; x += 7) ellipse(c, x, 6, 2, 2, b, null)
      poly(c, [[-8, -2], [-2, -16], [10, -16], [12, -2]], b, INK, 2)
      ellipse(c, 6, 20, 8, 4, shade(a, -0.2), INK, 2)
      ellipse(c, 18, -2, 6, 6, '#ffffff')
      ellipse(c, 19, -2, 3, 3, INK, null)
      sparkle(c, 28, -28)
    },

    claw(c, [a, b]) {
      c.beginPath()
      c.moveTo(-30, 26)
      c.quadraticCurveTo(-26, -20, 10, -28)
      c.quadraticCurveTo(34, -30, 30, -8)
      c.lineTo(6, -6)
      c.quadraticCurveTo(14, 8, 34, 6)
      c.quadraticCurveTo(30, 30, -30, 26)
      paint(c, a)
      ellipse(c, -6, 8, 10, 8, b, null)
      sparkle(c, 30, -30)
    },

    oyster(c, [a, b]) {
      c.beginPath()
      c.moveTo(-32, 8)
      c.bezierCurveTo(-30, -26, 24, -30, 32, -4)
      c.bezierCurveTo(36, 22, -28, 30, -32, 8)
      paint(c, a)
      c.beginPath()
      c.ellipse(0, 2, 22, 14, -0.1, 0, Math.PI * 2)
      paint(c, b, INK, 2)
      ellipse(c, 4, 2, 8, 6, '#f8f6ee', INK, 1.5)
      sparkle(c, 28, -26)
    },

    seaglass(c, [a, b]) {
      for (const [x, y, r, col] of [[-12, 6, 18, a], [16, -8, 12, b], [14, 18, 9, '#9fc8f0']]) {
        c.beginPath()
        c.ellipse(x, y, r, r * 0.8, 0.4, 0, Math.PI * 2)
        c.globalAlpha = 0.85
        paint(c, col)
        c.globalAlpha = 1
        ellipse(c, x - r * 0.3, y - r * 0.3, r * 0.25, r * 0.15, '#ffffff', null)
      }
      sparkle(c, 28, -28)
    },

    horseshoe(c, [a, b]) {
      line(c, 0, 18, 0, 46, shade(a, -0.2), 4)
      c.beginPath()
      c.moveTo(-34, 10)
      c.quadraticCurveTo(-34, -30, 0, -30)
      c.quadraticCurveTo(34, -30, 34, 10)
      c.quadraticCurveTo(0, 2, -34, 10)
      paint(c, a)
      poly(c, [[-18, 6], [18, 6], [12, 24], [-12, 24]], b)
      for (const d of [-1, 1]) ellipse(c, d * 12, -14, 3, 2, INK, null)
      ellipse(c, 0, 36, 6, 4, '#3a6ad0', INK, 1.5)
      sparkle(c, 30, -28)
    },

    card(c, [a, b]) {
      rrect(c, -36, -24, 72, 48, 8, '#ffffff')
      rrect(c, -30, -18, 26, 30, 5, a, INK, 2)
      ellipse(c, -17, -2, 9, 6, '#f8d8e0', INK, 1.5)
      for (const [x, y] of [[-20, -4], [-14, 0], [-18, 2]]) ellipse(c, x, y, 1.4, 1.4, '#8a6a7a', null)
      for (const y of [-12, -2, 8]) line(c, 2, y, 28, y, b, 3)
      sparkle(c, 32, -28)
    },

    sand(c, [a, b]) {
      c.beginPath()
      c.moveTo(-40, 26)
      c.quadraticCurveTo(-20, -10, 0, -8)
      c.quadraticCurveTo(22, -10, 40, 26)
      c.closePath()
      paint(c, a)
      for (let i = 0; i < 18; i++) ellipse(c, -26 + (i * 13) % 52, 4 + ((i * 7) % 18), 1.6, 1.6, b, null)
      c.save()
      c.translate(16, 10)
      poly(c, [[0, -10], [3, -2], [10, -2], [4, 3], [6, 10], [0, 6], [-6, 10], [-4, 3], [-10, -2], [-3, -2]], '#ff9a8a', INK, 1.5)
      c.restore()
      sparkle(c, 28, -26)
    },

    snailshell(c, [a, b]) {
      c.beginPath()
      c.moveTo(-26, 24)
      c.quadraticCurveTo(-34, -14, 0, -30)
      c.quadraticCurveTo(30, -18, 28, 10)
      c.quadraticCurveTo(10, 30, -26, 24)
      paint(c, a)
      c.beginPath()
      for (let i = 0; i <= 30; i++) {
        const t = i / 30
        const ang = t * Math.PI * 3
        const r = 20 * (1 - t)
        const x = 2 + Math.cos(ang) * r
        const y = -2 + Math.sin(ang) * r
        i ? c.lineTo(x, y) : c.moveTo(x, y)
      }
      paint(c, null, b, 3)
      ellipse(c, -16, 16, 8, 5, shade(a, -0.3), null)
      sparkle(c, 28, -26)
    },

    coral(c, [a, b]) {
      rrect(c, -20, 30, 40, 8, 4, '#8a6a5a')
      const branch = (x, y, ang, len, w, depth) => {
        const x2 = x + Math.sin(ang) * len
        const y2 = y - Math.cos(ang) * len
        line(c, x, y, x2, y2, INK, w + 3)
        line(c, x, y, x2, y2, depth % 2 ? b : a, w)
        if (depth > 0) {
          branch(x2, y2, ang - 0.5, len * 0.7, w * 0.75, depth - 1)
          branch(x2, y2, ang + 0.5, len * 0.7, w * 0.75, depth - 1)
        }
      }
      branch(0, 30, 0, 22, 8, 3)
      sparkle(c, 28, -28)
    },

    flyingfish(c, [a, b]) {
      for (const d of [-1, 1]) poly(c, [[-4, 0], [-18, d * 30], [12, d * 6]], shade(b, -0.05), INK, 2)
      poly(c, [[-28, 0], [-42, -10], [-38, 0], [-42, 10]], a)
      ellipse(c, 0, 0, 28, 10, a)
      ellipse(c, 4, 4, 20, 4, b, null)
      ellipse(c, 18, -2, 3, 3, INK, null)
      sparkle(c, 30, -26)
    },

    nautilus(c, [a, b]) {
      ellipse(c, 0, 0, 32, 28, a)
      c.save()
      c.beginPath()
      c.ellipse(0, 0, 32, 28, 0, 0, Math.PI * 2)
      c.clip()
      for (let i = 0; i < 7; i++) {
        const ang = -Math.PI * 0.9 + i * 0.42
        line(c, 6, 2, 6 + Math.cos(ang) * 40, 2 + Math.sin(ang) * 40, b, 4)
      }
      c.restore()
      ellipse(c, 0, 0, 32, 28, null, INK, 3)
      c.beginPath()
      c.arc(6, 2, 10, 0, Math.PI * 1.6)
      paint(c, null, INK, 2.5)
      ellipse(c, -28, 10, 9, 9, '#f2c6a0')
      sparkle(c, 30, -28)
    },
  }

  // ---------------------------------------------------------------- 裝備與材料

  const REGION_COLOR = { sky: ['#7ec8f0', '#ffffff'], land: ['#c99a5a', '#f2e2b0'], water: ['#5aa7d8', '#f4b6c6'] }

  /** 裝備的小圖：武器是爪套、護身是盾牌形狀，飾品照掉落地圖是羽毛、石頭、貝殼墜飾。 */
  function drawGear(c, item) {
    const [a, b] = REGION_COLOR[item.region] || REGION_COLOR.land
    if (item.kind === 'weapon') {
      ellipse(c, -4, 8, 22, 20, a)
      for (const x of [-16, -4, 8]) poly(c, [[x - 4, -8], [x + 1, -34], [x + 5, -8]], '#f2f2f6', INK, 2)
      ellipse(c, -4, 12, 10, 8, b, null)
      ellipse(c, 18, 2, 7, 9, a, INK, 2.5)
    } else if (item.kind === 'armor') {
      c.beginPath()
      c.moveTo(0, -34)
      c.lineTo(28, -22)
      c.quadraticCurveTo(28, 18, 0, 36)
      c.quadraticCurveTo(-28, 18, -28, -22)
      c.closePath()
      paint(c, a)
      c.beginPath()
      c.moveTo(0, -24)
      c.lineTo(18, -16)
      c.quadraticCurveTo(18, 12, 0, 26)
      c.quadraticCurveTo(-18, 12, -18, -16)
      c.closePath()
      paint(c, b, INK, 2)
    } else {
      line(c, -18, -34, 0, -16, INK, 2)
      line(c, 18, -34, 0, -16, INK, 2)
      if (item.region === 'sky') TREASURE.feather(c, ['#7ec8f0', '#ffffff'])
      else if (item.region === 'water') TREASURE.snailshell(c, ['#f4b6c6', '#ffffff'])
      else TREASURE.jade(c, ['#c99a5a', '#f2e2b0'])
    }
  }

  const MATERIAL_ART = {
    down: { shape: 'feather', c: ['#f4f4f8', '#d8dce8'] },
    windgem: { shape: 'jade', c: ['#6ad0d0', '#d8fff8'] },
    ore: { shape: 'rock', c: ['#b8a07a', '#e8d8b0'], v: 'round' },
    corestone: { shape: 'jade', c: ['#e8603a', '#ffd0a0'] },
    shellsand: { shape: 'sand', c: ['#f2e6c8', '#e0c89a'] },
    pearl: { shape: 'pearl', c: ['#f8f4ff', '#d8d0f0'] },
  }

  TREASURE.pearl = (c, [a, b]) => {
    ellipse(c, 0, 4, 24, 24, a)
    ellipse(c, -8, -4, 7, 5, '#ffffff', null)
    ellipse(c, 6, 10, 10, 6, b, null)
    sparkle(c, 26, -24)
  }

  // ---------------------------------------------------------------- 對外

  function drawArt(c, art, kind) {
    const table = kind === 'enemy' ? ENEMY : TREASURE
    const fn = table[art.shape] || (kind === 'enemy' ? ENEMY.sludge : TREASURE.rock)
    c.save()
    if (art.shape === 'drop' && kind !== 'enemy') TREASURE.drop(c, art)
    else fn(c, art.c, art.v)
    c.restore()
  }

  /** 畫在 size × size 的範圍裡，原點在左上角。opts.silhouette：還沒拿到的收藏品畫成剪影。 */
  function draw(c, kind, art, size, opts = {}) {
    c.save()
    c.translate(size / 2, size / 2)
    c.scale(size / 110, size / 110)
    if (kind === 'gear') drawGear(c, art)
    else if (kind === 'material') drawArt(c, MATERIAL_ART[art] || MATERIAL_ART.ore, 'treasure')
    else drawArt(c, art, kind)
    c.restore()
    if (opts.silhouette) {
      c.save()
      c.globalCompositeOperation = 'source-in'
      c.fillStyle = opts.silhouette
      c.fillRect(0, 0, size, size)
      c.restore()
    }
  }

  const cache = new Map()

  /** 畫成圖片（data URL）快取起來，冒險視窗的列表、圖鑑用。 */
  function icon(kind, art, px, opts = {}) {
    const key = `${kind}|${JSON.stringify(kind === 'gear' ? { k: art.kind, r: art.region } : art)}|${px}|${opts.silhouette || ''}`
    if (cache.has(key)) return cache.get(key)
    const cv = document.createElement('canvas')
    cv.width = px
    cv.height = px
    draw(cv.getContext('2d'), kind, art, px, opts)
    const url = cv.toDataURL()
    cache.set(key, url)
    return url
  }

  window.RpgArt = { draw, icon, shapes: { enemy: Object.keys(ENEMY), treasure: Object.keys(TREASURE) } }
})()
