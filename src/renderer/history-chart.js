'use strict'

/**
 * 設定視窗最上面的負載歷史小折線圖：每一項（CPU、GPU、記憶體、顯示卡記憶體、網路）底下一張，畫最近 5 分鐘。
 *
 * 一張圖一條線（網路是下載、上傳兩條）。百分比的圖固定 0～100%；網路的高度跟著這 5 分鐘最快的那一秒調整，
 * 左上角寫目前的刻度。線 2px、底下一條細的基準線；只有一條線的圖在線下面淡淡塗一層。
 * 滑鼠移上去，一條直線對到最近的那一秒，提示寫數值和幾秒前（數值本來就顯示在旁邊，提示只是多看到過去的）。
 * 顏色用 settings.css 的 --spark-1、--spark-2（藍、橘，明亮和黑暗各一組，色盲也分得開）。
 */
;(function () {
  const SPAN_MS = 5 * 60 * 1000
  const GAP_MS = 4000 // 兩個點隔超過這麼久（電腦睡眠、探測程式重開）就斷開，不連成一條斜線
  const LABEL_SPACE = 12 // 自動刻度的圖上面留給刻度文字的高度

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  }

  const has = (v) => v !== null && v !== undefined && !Number.isNaN(v)

  /** 畫布的像素跟著視窗縮放，線才不會糊。 */
  function fit(canvas) {
    const dpr = window.devicePixelRatio || 1
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const pw = Math.max(1, Math.round(w * dpr))
    const ph = Math.max(1, Math.round(h * dpr))
    if (canvas.width !== pw) canvas.width = pw
    if (canvas.height !== ph) canvas.height = ph
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { ctx, w, h }
  }

  /**
   * 自動刻度（網路）：這 5 分鐘最快的那一秒再往上取整，最少 floor（閒著的小流量才不會畫成滿格的大起伏）。
   * 取整是照「顯示的單位」算的（unit：網速資料是位元組、顯示是位元，unit 是 8），刻度才會是 1、2、5、10 Mbps 這種好讀的數字。
   */
  function autoMax(points, keys, floor, unit) {
    let max = floor
    for (const p of points) for (const k of keys) if (has(p[k]) && p[k] > max) max = p[k]
    const shown = max * unit
    const mag = 10 ** Math.floor(Math.log10(shown))
    const step = [1, 2, 5, 10].find((s) => s * mag >= shown)
    return (step * mag) / unit
  }

  /**
   * 畫一張圖。chart：
   *   canvas、lines: [{ key, color: CSS 變數名 }]、max（固定刻度，null 是自動）、floor、unit（自動刻度的最小值、顯示單位的倍數）、
   *   maxLabel(max)（自動刻度時左上角寫的字）、hoverT（滑鼠對到的那一秒，沒有是 null）
   */
  function draw(chart, points, now) {
    const { ctx, w, h } = fit(chart.canvas)
    ctx.clearRect(0, 0, w, h)
    if (w < 2 || h < 2) return

    const keys = chart.lines.map((l) => l.key)
    const auto = chart.max === null
    const max = auto ? autoMax(points, keys, chart.floor, chart.unit || 1) : chart.max
    const top = auto ? LABEL_SPACE : 2
    const x = (t) => w - ((now - t) / SPAN_MS) * w
    const y = (v) => h - 1 - (Math.max(0, Math.min(v, max)) / max) * (h - 1 - top)

    // 基準線：細的、退在後面
    ctx.fillStyle = cssVar('--bar-track')
    ctx.fillRect(0, h - 1, w, 1)

    if (auto && chart.maxLabel) {
      ctx.fillStyle = cssVar('--muted')
      ctx.font = '10px "Segoe UI", "Microsoft JhengHei", sans-serif'
      ctx.textBaseline = 'top'
      ctx.fillText(chart.maxLabel(max), 0, 0)
    }

    // 每條線拆成好幾段：讀不到（null）或隔太久的地方斷開
    for (const line of chart.lines) {
      const color = cssVar(line.color)
      const segments = []
      let seg = null
      let prevT = null
      for (const p of points) {
        const v = p[line.key]
        if (!has(v) || (prevT !== null && p.t - prevT > GAP_MS)) seg = null
        if (has(v)) {
          if (!seg) segments.push((seg = []))
          seg.push([x(p.t), y(v)])
        }
        prevT = p.t
      }

      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.strokeStyle = color
      for (const s of segments) {
        if (chart.lines.length === 1 && s.length > 1) {
          // 只有一條線的圖：線下面淡淡塗一層（大約 12%）
          ctx.beginPath()
          ctx.moveTo(s[0][0], h - 1)
          for (const [px, py] of s) ctx.lineTo(px, py)
          ctx.lineTo(s[s.length - 1][0], h - 1)
          ctx.closePath()
          ctx.globalAlpha = 0.12
          ctx.fillStyle = color
          ctx.fill()
          ctx.globalAlpha = 1
        }
        ctx.beginPath()
        s.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)))
        if (s.length === 1) ctx.lineTo(s[0][0] + 0.01, s[0][1]) // 只有一個點也畫得出一個圓點
        ctx.stroke()
      }
    }

    // 滑鼠對到的那一秒：一條細直線，線上的點加一圈底色的邊
    const hp = chart.hoverT === null ? null : nearest(points, chart.hoverT)
    if (hp) {
      const hx = x(hp.t)
      ctx.fillStyle = cssVar('--muted')
      ctx.globalAlpha = 0.6
      ctx.fillRect(Math.round(hx), 0, 1, h)
      ctx.globalAlpha = 1
      for (const line of chart.lines) {
        const v = hp[line.key]
        if (!has(v)) continue
        ctx.beginPath()
        ctx.arc(hx, y(v), 3.5, 0, Math.PI * 2)
        ctx.fillStyle = cssVar(line.color)
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = cssVar('--bg')
        ctx.stroke()
      }
    }
  }

  /** 離時間 t 最近的那個點。 */
  function nearest(points, t) {
    let best = null
    for (const p of points) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p
    return best
  }

  /** 滑鼠在畫布上的位置換成時間。 */
  function timeAt(canvas, clientX, now) {
    const r = canvas.getBoundingClientRect()
    const fx = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    return now - (1 - fx) * SPAN_MS
  }

  /** 「現在」、「12 秒前」、「3 分 05 秒前」。 */
  function ago(ms) {
    const s = Math.round(ms / 1000)
    if (s < 2) return '現在'
    if (s < 60) return `${s} 秒前`
    return `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒前`
  }

  window.HistoryChart = { SPAN_MS, draw, nearest, timeAt, ago }
})()
