'use strict'

/**
 * 造型包的圖（docs/skins.md）：sprite sheet 切格子、照動畫播、畫成小圖示。
 *
 * 圖是主程序讀檔轉成 data URL 給的（getSheet），第一次用到才要；還沒載入好之前畫不出來，
 * 載入好了叫 onReady（冒險視窗拿來重畫目前的分頁）。
 * 對齊點是每一格的下緣中間（腳底），anchorY 往上調；圖預設面向右邊，faceLeft 的 sheet 會自動翻過來。
 */
;(function () {
  const packs = new Map()   // id → 檢查過的造型包（主程序 skins.js 整理的格式）
  const sheets = new Map()  // 'pack|sheet' → { img, ready }
  const icons = new Map()   // 圖示的 data URL 快取
  let getSheet = null       // (packId, sheetId) → Promise<data URL>
  // 放大縮小時瀏覽器會混到旁邊那一格的邊緣（sprite sheet 常見的「滲色」），切的時候往內縮半格像素
  const INSET = 0.5
  let onReady = () => {}

  function setPacks(list, loader, ready) {
    for (const p of list) packs.set(p.id, p)
    getSheet = loader
    if (ready) onReady = ready
  }

  function sheetDef(pack, sid) {
    const p = packs.get(pack)
    return p && p.sheets[sid]
  }

  /** 這張 sheet 的圖；還沒載入的話開始載入，回傳 null。 */
  function sheetImg(pack, sid) {
    const key = `${pack}|${sid}`
    let s = sheets.get(key)
    if (!s) {
      s = { img: new Image(), ready: false }
      sheets.set(key, s)
      if (getSheet) {
        getSheet(pack, sid).then((url) => {
          if (!url) return
          s.img.onload = () => {
            s.ready = true
            onReady()
          }
          s.img.src = url
        }).catch(() => { /* 讀不到就一直畫不出來，不影響其他東西 */ })
      }
    }
    return s.ready ? s.img : null
  }

  /** 動畫在時間 t（秒）是第幾格；once 的播完停在最後一格。 */
  function frameAt(anim, t, once) {
    const n = anim.frames.length
    t = Math.max(0, t)
    // 每格各停多久（delays，毫秒）：照累計的時間找現在是哪一格
    if (anim.delays) {
      const total = duration(anim)
      let left = once ? Math.min(t, total - 1e-6) : t % total
      for (let i = 0; i < n; i++) {
        left -= anim.delays[i] / 1000
        if (left < 0) return anim.frames[i]
      }
      return anim.frames[n - 1]
    }
    let i = Math.floor(t * anim.fps)
    i = once ? Math.min(n - 1, i) : i % n
    return anim.frames[i]
  }

  /** 把數字打散成 0～1（同一個 seed 每次都一樣），挑版本用。 */
  function hash01(n) {
    let x = Math.floor(n) | 0
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
    x ^= x >>> 16
    return (x >>> 0) / 4294967296
  }

  /**
   * 有好幾個版本的動作（pack.json 寫成清單，alts 是第二個以後的）挑一個：
   * 一次性的（once，攻擊、被打、倒下）照 seed 挑，同一次出手中途不會換；
   * 一直循環的（站著、走路）每播完一輪換一次。回傳 { anim, t }：挑到的版本、在這個版本裡播到幾秒。
   */
  function variant(anim, t, once, seed = 0) {
    if (!anim || !anim.alts || !anim.alts.length) return { anim, t }
    const all = [anim].concat(anim.alts)
    if (once) return { anim: all[Math.floor(hash01(seed * 7919 + 13) * all.length)], t }
    const cycle = Math.max(...all.map(duration))
    const n = Math.floor(Math.max(0, t) / cycle)
    const pick = all[Math.floor(hash01(n * 104729 + seed) * all.length)]
    return { anim: pick, t: Math.min(Math.max(0, t) - n * cycle, duration(pick) - 1e-6) }
  }

  /** 動畫播完一次要幾秒。 */
  function duration(anim) {
    if (anim.delays) return anim.delays.reduce((a, b) => a + b, 0) / 1000
    return anim.frames.length / anim.fps
  }

  /**
   * 畫一格：(x, y) 是腳底中間，h 是畫出來的高度（照比例縮放），dir -1 是面向左邊。
   * 回傳畫的寬、高（還沒載入就是 null）。
   */
  function drawFrame(c, pack, sid, frame, x, y, h, dir = 1) {
    const def = sheetDef(pack, sid)
    const img = def && sheetImg(pack, sid)
    if (!img) return null
    const k = h / def.frameH
    const w = def.frameW * k
    const sx = (frame % def.cols) * def.frameW
    const sy = Math.floor(frame / def.cols) * def.frameH
    c.save()
    c.translate(x, y + def.anchorY * k)
    // 圖預設面向右；faceLeft 的圖先翻過來，dir 是要面向哪邊
    if ((def.faceLeft ? -1 : 1) * dir < 0) c.scale(-1, 1)
    c.drawImage(img, sx + INSET, sy + INSET, def.frameW - INSET * 2, def.frameH - INSET * 2, -w / 2, -h, w, h)
    c.restore()
    return { w, h }
  }

  /** 照動畫畫：t 是這個動畫開始播了幾秒；seed 決定有好幾個版本的動作挑哪一個（見 variant）。 */
  function drawAnim(c, pack, anim, t, x, y, h, dir = 1, once = false, seed = 0) {
    if (!anim) return null
    const v = variant(anim, t, once, seed)
    return drawFrame(c, pack, v.anim.sheet, frameAt(v.anim, v.t, once), x, y, h, dir)
  }

  /** 一格的長寬比（寬 ÷ 高）。 */
  function aspect(pack, sid) {
    const def = sheetDef(pack, sid)
    return def ? def.frameW / def.frameH : 1
  }

  /**
   * 畫成 px × px 的小圖示（data URL），置中、照比例放到剛好；silhouette 是剪影的顏色（圖鑑還沒拿到的）。
   * 還沒載入回傳 ''（載入好會叫 onReady，重畫的時候就有了）。
   */
  function icon(pack, sid, frame, px, silhouette) {
    const key = `${pack}|${sid}|${frame}|${px}|${silhouette || ''}`
    if (icons.has(key)) return icons.get(key)
    const def = sheetDef(pack, sid)
    const img = def && sheetImg(pack, sid)
    if (!img) return ''
    const cv = document.createElement('canvas')
    cv.width = px
    cv.height = px
    const c = cv.getContext('2d')
    const k = Math.min(px / def.frameW, px / def.frameH) * 0.92
    const w = def.frameW * k
    const h = def.frameH * k
    c.save()
    c.translate(px / 2, (px + h) / 2)
    if (def.faceLeft) c.scale(-1, 1)
    c.drawImage(img, (frame % def.cols) * def.frameW + INSET, Math.floor(frame / def.cols) * def.frameH + INSET, def.frameW - INSET * 2, def.frameH - INSET * 2, -w / 2, -h, w, h)
    c.restore()
    if (silhouette) {
      c.globalCompositeOperation = 'source-in'
      c.fillStyle = silhouette
      c.fillRect(0, 0, px, px)
    }
    const url = cv.toDataURL()
    icons.set(key, url)
    return url
  }

  window.SkinArt = { setPacks, drawFrame, drawAnim, frameAt, duration, variant, aspect, icon, sheetDef }
})()
