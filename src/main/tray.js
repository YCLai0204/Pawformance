'use strict'

/**
 * 右下角的系統匣圖示：圖示跟著吉祥物換（螃蟹跟著負載變色、小鳥搖頭、其他動物和造型包角色一張固定的）、
 * 滑鼠指著的提示文字、照設定「直接顯示 / 收進 ^」。圖示一直都在，設定裡關掉只是收進 ^ 裡。
 *
 * 從 main.js 拆出來（2026-12-10）；要用到的設定、吉祥物視窗、選單都由 main.js 用 hooks 給：
 *   label                 小圖示預設的提示（程式名稱）
 *   config()              現在的設定（讀 mascot、showTray、promotedTrayPaths）
 *   update(patch)         改設定（記下哪個 exe 位置已經照設定改過）
 *   mascotWindow()        吉祥物視窗（圖示用它的畫法畫）
 *   load()                現在的負載（0～100），螃蟹的顏色、小鳥搖頭的速度
 *   isPackMascot(id)、packChar(id)  造型包的角色
 *   menu()                右鍵選單
 *   onClick()             左鍵（打開設定視窗）
 *   onWindowIcon(icon)    兩個小腳掌的視窗圖示畫好了（設定視窗已經開著的話換上去）
 *   mascots               原本的吉祥物 id（config.js 的 MASCOTS）
 */

const { Tray, nativeImage } = require('electron')
const { execFile } = require('child_process')
const fs = require('fs')

const { createCrabIcon } = require('./tray-icon')
// 網速、記憶體大小、電池的寫法（跟設定視窗、數值標籤同一份）
const Format = require('../renderer/format')

// 系統匣圖示每 5% 一種顏色；Windows 在 100% / 150% / 200% 縮放下分別要 16 / 24 / 32px
const TRAY_BUCKETS = Array.from({ length: 21 }, (_, i) => i * 5)
const TRAY_SCALES = [[1, 16], [1.5, 24], [2, 32]]
// 右下角的小鳥是搖頭動畫（桌面上的小鳥不搖頭）：一個搖頭週期畫成幾張，依負載換張的速度
const BIRD_FRAMES = 8
const BIRD_CYCLES_PER_SEC = [0.6, 2.5] // 0% 與 100% 負載時每秒搖幾個週期
// 視窗圖示（工作列、Alt+Tab）在 100% / 150% / 200% 縮放下分別要 32 / 48 / 64px
const WINDOW_ICON_SCALES = [[1, 32], [1.5, 48], [2, 64]]
// 圖示第一次出現後 Explorer 才會建立它的紀錄，所以分幾次、越等越久去找
const PROMOTE_RETRY_MS = [1500, 3000, 6000, 12000, 20000]
// Windows 小圖示的提示最多 127 個字，超過會被切掉
const TRAY_TIP_MAX = 127

/**
 * Windows 11 預設把新程式的系統匣圖示收進 ^ 箭頭裡，要使用者自己到
 * 「設定 → 個人化 → 工作列 → 其他系統匣圖示」打開。那個開關其實就是
 * HKCU\Control Panel\NotifyIconSettings\<id> 底下的 IsPromoted（1 直接顯示、0 收進 ^），
 * 每筆紀錄用 ExecutablePath 對應到 exe。
 *
 * 系統匣圖示一直都在，設定裡的「在右下角顯示小圖示」決定 IsPromoted：
 * 每個 exe 位置第一次啟動時照設定改一次，之後使用者若在 Windows 設定裡自己改了，就尊重他的選擇；
 * 只有在設定視窗切換這個選項時才會再改。Windows 10 用的是另一種二進位格式，找不到紀錄就放棄。
 *
 * exe 路徑和要改成的值用環境變數傳進去，使用者名稱是中文的電腦也不會有編碼問題。
 */
const PROMOTE_TRAY_PS = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$exe = $env:PAWFORMANCE_EXE',
  '$want = [int]$env:PAWFORMANCE_PROMOTE',
  "$result = 'notfound'",
  "foreach ($key in Get-ChildItem 'HKCU:\\Control Panel\\NotifyIconSettings') {",
  '  $p = Get-ItemProperty $key.PSPath',
  '  if ($p.ExecutablePath -and $p.ExecutablePath -eq $exe) {',
  "    if ([int]$p.IsPromoted -eq $want) { if ($result -eq 'notfound') { $result = 'already' } }",
  "    else { Set-ItemProperty $key.PSPath -Name IsPromoted -Value $want -Type DWord; $result = 'changed' }",
  '  }',
  '}',
  '$result',
].join('\n')

function createTrayIcon(hooks) {
  // 系統匣圖示：螃蟹跟著負載變色、小鳥搖頭動畫，其他動物用 window.MascotArt[id].renderIcon 畫一張固定的
  const STATIC_TRAY_MASCOTS = hooks.mascots.filter((id) => id !== 'crab' && id !== 'bird')

  let tray = null
  let lastIconLoad = -1
  let lastTip = null // 上一次設定的提示文字（重新建立小圖示時清掉）
  let promoteTimer = null
  const trayIcons = new Map()
  const birdIcons = []
  const staticIcons = new Map()
  const skinIcons = new Map() // 造型包角色 id → 系統匣圖示（用到才畫）
  let pawIcon = null // 設定視窗的工作列圖示：兩個小腳掌（paw.js），跟 exe 圖示一樣
  let birdFrame = 0
  let birdTimer = null

  const config = () => hooks.config()
  const liveWindow = () => {
    const w = hooks.mascotWindow()
    return w && !w.isDestroyed() ? w : null
  }

  /**
   * 系統匣圖示跟工具列上的螃蟹用同一份 crab.js 畫法：趁螃蟹視窗載入好，
   * 一次把 21 種顏色 × 3 種解析度畫好快取起來。視窗隱藏時一樣能畫。
   * 還沒畫好、或畫失敗時，trayImage() 會退回 tray-icon.js 的點陣版本，
   * 確保系統匣入口無論如何都存在。
   */
  async function prepareIcons() {
    const win = liveWindow()
    if (!win) return
    const sizes = TRAY_SCALES.map(([, px]) => px)
    const script = `(() => {
    const crab = {}
    for (const b of ${JSON.stringify(TRAY_BUCKETS)}) {
      const hue = window.CrabArt.loadToHue(b)
      crab[b] = ${JSON.stringify(sizes)}.map((px) => window.CrabArt.renderIcon(px, hue))
    }
    const bird = []
    for (let i = 0; i < ${BIRD_FRAMES}; i++) {
      bird.push(${JSON.stringify(sizes)}.map((px) => window.BirdArt.renderIcon(px, i / ${BIRD_FRAMES})))
    }
    const statics = {}
    for (const id of ${JSON.stringify(STATIC_TRAY_MASCOTS)}) {
      const art = (window.MascotArt || {})[id]
      if (art) statics[id] = ${JSON.stringify(sizes)}.map((px) => art.renderIcon(px))
    }
    const paw = window.PawArt ? ${JSON.stringify(WINDOW_ICON_SCALES.map(([, px]) => px))}.map((px) => window.PawArt.renderIcon(px)) : null
    return { crab, bird, statics, paw }
  })()`
    const { crab, bird, statics, paw } = await withTimeout(win.webContents.executeJavaScript(script), 5000)
    for (const b of TRAY_BUCKETS) trayIcons.set(b, toImage(crab[b]))
    birdIcons.length = 0
    bird.forEach((urls) => birdIcons.push(toImage(urls)))
    for (const [id, urls] of Object.entries(statics)) staticIcons.set(id, toImage(urls))
    if (paw) {
      pawIcon = nativeImage.createEmpty()
      WINDOW_ICON_SCALES.forEach(([scaleFactor], i) => pawIcon.addRepresentation({ scaleFactor, dataURL: paw[i] }))
      hooks.onWindowIcon(pawIcon) // 圖示畫好之前就打開的設定視窗
    }
  }

  /** 系統匣三種解析度的 data URL 合成一張圖示。 */
  function toImage(urls) {
    const img = nativeImage.createEmpty()
    TRAY_SCALES.forEach(([scaleFactor], i) => img.addRepresentation({ scaleFactor, dataURL: urls[i] }))
    return img
  }

  /**
   * 造型包角色的系統匣圖示：跟冒險視窗夥伴列表同一張（SkinArt.icon，站著那個動作的第一格），在吉祥物視窗畫，
   * 再切掉透明的邊放到剛好。sheet 還沒載入時 icon 會回傳空字串，等一下再試；畫不出來就繼續用螃蟹。
   */
  async function prepareSkinIcon(id) {
    const c = hooks.packChar(id)
    const win = liveWindow()
    if (!c || !c.anims.idle || skinIcons.has(id) || !win) return
    const pack = id.split(':')[0]
    const { sheet, frames } = c.anims.idle
    const script = `(async () => {
    for (let i = 0; i < 50; i++) {
      const art = window.SkinArt
      const big = art && art.sheetDef(${JSON.stringify(pack)}, ${JSON.stringify(sheet)}) && art.icon(${JSON.stringify(pack)}, ${JSON.stringify(sheet)}, ${JSON.stringify(frames[0])}, 256)
      if (big) {
        // 畫格四周的空白切掉再縮，16 px 才看得清楚
        const img = new Image()
        img.src = big
        await img.decode()
        const cv = document.createElement('canvas')
        cv.width = cv.height = 256
        const c = cv.getContext('2d')
        c.drawImage(img, 0, 0)
        const d = c.getImageData(0, 0, 256, 256).data
        let x0 = 256, y0 = 256, x1 = -1, y1 = -1
        for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
          if (d[(y * 256 + x) * 4 + 3] > 16) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
        }
        if (x1 < 0) return null
        const w = x1 - x0 + 1
        const h = y1 - y0 + 1
        return ${JSON.stringify(TRAY_SCALES.map(([, px]) => px))}.map((px) => {
          const out = document.createElement('canvas')
          out.width = out.height = px
          const k = px / Math.max(w, h)
          const o = out.getContext('2d')
          o.imageSmoothingQuality = 'high'
          o.drawImage(cv, x0, y0, w, h, (px - w * k) / 2, (px - h * k) / 2, w * k, h * k)
          return out.toDataURL()
        })
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    return null
  })()`
    const urls = await withTimeout(win.webContents.executeJavaScript(script), 8000)
    if (urls) skinIcons.set(id, toImage(urls))
  }

  /** 這隻吉祥物用固定圖示的話回傳那張圖示（還沒畫好就是 null，先用螃蟹的頂著）。 */
  function staticTrayIcon() {
    const mascot = config().mascot
    if (hooks.isPackMascot(mascot)) return skinIcons.get(mascot) || null
    return STATIC_TRAY_MASCOTS.includes(mascot) ? staticIcons.get(mascot) || null : null
  }

  /** 設定視窗等地方要用的「目前吉祥物」圖示。 */
  function mascotIcon() {
    if (config().mascot === 'bird' && birdIcons.length) return birdIcons[0]
    return staticTrayIcon() || trayImage(0)
  }

  function bucketOf(load) {
    return Math.round(Math.max(0, Math.min(100, load || 0)) / 5) * 5
  }

  function trayImage(bucket) {
    return trayIcons.get(bucket) || createCrabIcon(bucket)
  }

  /** 負載變了：只有螃蟹跟著負載變色；小鳥用計時器換張，其他動物是固定的一張。 */
  function refreshLoad(load) {
    if (!tray || config().mascot !== 'crab') return
    const bucket = bucketOf(load)
    if (bucket === lastIconLoad) return
    lastIconLoad = bucket
    tray.setImage(trayImage(bucket))
  }

  /** 小鳥搖頭：一張接一張換，負載越高換得越快。 */
  function tickBirdIcon() {
    clearTimeout(birdTimer)
    birdTimer = null
    if (!tray || config().mascot !== 'bird') return
    if (birdIcons.length) {
      birdFrame = (birdFrame + 1) % birdIcons.length
      tray.setImage(birdIcons[birdFrame])
    }
    const t = Math.max(0, Math.min(1, hooks.load() / 100))
    const [slow, fast] = BIRD_CYCLES_PER_SEC
    const cyclesPerSec = slow + (fast - slow) * t
    birdTimer = setTimeout(tickBirdIcon, Math.round(1000 / (cyclesPerSec * BIRD_FRAMES)))
  }

  /** 換吉祥物、或系統匣重新建立後，讓圖示回到對的樣子。 */
  function applyMascot() {
    clearTimeout(birdTimer)
    birdTimer = null
    if (!tray) return
    const mascot = config().mascot
    if (mascot === 'bird') {
      tickBirdIcon()
    } else if (staticTrayIcon()) {
      tray.setImage(staticTrayIcon())
    } else if (hooks.isPackMascot(mascot)) {
      // 造型包角色：第一次用到才畫（原本的圖示畫好之後吉祥物視窗才確定載入好了），畫好再換上去
      tray.setImage(trayImage(bucketOf(hooks.load())))
      if (!trayIcons.size) return
      prepareSkinIcon(mascot)
        .then(() => { if (config().mascot === mascot && skinIcons.has(mascot)) applyMascot() })
        .catch((err) => console.error('[tray] 畫造型包角色的系統匣圖示失敗，繼續使用螃蟹：', err))
    } else {
      lastIconLoad = -1
      refreshLoad(hooks.load())
    }
  }

  function create() {
    lastIconLoad = -1
    lastTip = null
    tray = new Tray(trayImage(bucketOf(hooks.load())))
    tray.setToolTip(hooks.label)
    tray.setContextMenu(hooks.menu())
    tray.on('click', () => hooks.onClick()) // 左鍵直接開設定，右鍵才是選單
    applyMascot()

    clearTimeout(promoteTimer)
    promoteTimer = setTimeout(() => syncPromotion(0, false), PROMOTE_RETRY_MS[0])
  }

  function destroy() {
    clearTimeout(promoteTimer)
    clearTimeout(birdTimer)
    birdTimer = null
    if (tray) tray.destroy()
    tray = null
  }

  /** 選單的項目變了（例如冒險模式打開、關掉）。 */
  function refreshMenu() {
    if (tray) tray.setContextMenu(hooks.menu())
  }

  /** 新的數值：提示的文字沒變就不重設，省一次系統呼叫。 */
  function showMetrics(state) {
    if (!tray) return
    const tip = tipText(state)
    if (tip === lastTip) return
    lastTip = tip
    tray.setToolTip(tip)
  }

  /** 設定視窗切換「在右下角顯示小圖示」：照新的設定改 Windows 的紀錄（直接顯示 / 收進 ^）。 */
  function applyVisibility() {
    if (!tray) create()
    syncPromotion(0, true)
  }

  /**
   * 照「在右下角顯示小圖示」改 Windows 的紀錄。force 是設定視窗剛切換過（一定要改）；
   * 不是的話（啟動時）這個 exe 位置已經改過一次就不再動，尊重使用者在 Windows 設定裡的選擇。
   * promotedTrayPaths 記的是「已經照設定改過一次」的 exe 位置（名稱沿用舊版）。
   */
  function syncPromotion(attempt, force) {
    if (process.platform !== 'win32' || !tray) return
    const exe = longPath(process.execPath)
    if (attempt === 0) forgetMissingPaths(exe)
    const c = config()
    const known = (c.promotedTrayPaths || []).some((p) => p.toLowerCase() === exe.toLowerCase())
    if (known && !force) return

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PROMOTE_TRAY_PS, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 15000, env: { ...process.env, PAWFORMANCE_EXE: exe, PAWFORMANCE_PROMOTE: c.showTray ? '1' : '0' } },
      (_err, stdout) => {
        const result = String(stdout || '').trim()
        if (result === 'changed' || result === 'already') {
          if (!known) hooks.update({ promotedTrayPaths: [...(config().promotedTrayPaths || []), exe] })
          // 剛改好的話重新掛一次圖示，Explorer 重新登記時就會照新設定顯示或收進 ^
          if (result === 'changed' && tray) {
            destroy()
            create()
          }
        } else if (attempt + 1 < PROMOTE_RETRY_MS.length) {
          promoteTimer = setTimeout(() => syncPromotion(attempt + 1, force), PROMOTE_RETRY_MS[attempt + 1])
        }
      }
    )
  }

  /**
   * 把 promotedTrayPaths 裡已經不存在的 exe 拿掉。portable exe 每次打包會換一個暫存資料夾名稱
   * （%TEMP%\<每次打包不同>\Pawformance.exe），結束時整個資料夾會被刪掉，
   * 不清的話每換一個版本就多一筆永遠用不到的路徑。這次正在跑的 exe 一定留著。
   */
  function forgetMissingPaths(exe) {
    const list = config().promotedTrayPaths || []
    const kept = list.filter((p) => typeof p === 'string' && (p.toLowerCase() === exe.toLowerCase() || fs.existsSync(p)))
    if (kept.length !== list.length) hooks.update({ promotedTrayPaths: kept })
  }

  return {
    create,
    destroy,
    prepareIcons,
    applyMascot,
    refreshLoad,
    refreshMenu,
    showMetrics,
    applyVisibility,
    mascotIcon,
    /** 視窗用的圖示：兩個小腳掌；還沒畫好的話先用吉祥物。 */
    windowIcon: () => pawIcon || mascotIcon(),
  }
}

/**
 * 轉成長檔名。portable exe 解壓到 %TEMP% 執行，使用者資料夾名稱有空白之類的時候，
 * process.execPath 會是 8.3 短檔名（C:\Users\WINDOW~1\...），但 Windows 的系統匣紀錄存的是長檔名，
 * 直接比對會永遠找不到。
 */
function longPath(p) {
  try {
    return fs.realpathSync.native(p)
  } catch (_) {
    return p
  }
}

/** 右下角小圖示的提示：一項一行，放不下的時候從最後面（最吃 CPU 的程式）開始省略。 */
function tipText(state) {
  const gpu = state.gpu
  const vram = gpu.vram.length ? `  VRAM ${gpu.vram.map((v) => Format.usedOfTotal(v.used, v.total)).join('、')}` : ''
  const battery = Format.battery(state.battery)
  const top = state.topCpu[0]
  const lines = [
    `CPU ${Format.percent(state.cpu.load)}  ${Format.temp(state.cpu.temp) || 'N/A'}`,
    `GPU ${Format.percent(gpu.load)}  ${Format.temp(gpu.temp) || 'N/A'}${vram}`,
    `記憶體 ${Format.percent(state.mem.load)}  ${Format.usedOfTotal(state.mem.used, state.mem.total)}`,
    `網路 ${Format.net(state.net)}`,
    battery && `電池 ${battery}`,
    top && `最吃 CPU：${top.name} ${Format.percent(top.cpu)}`,
  ].filter(Boolean)
  let tip = ''
  for (const line of lines) {
    const next = tip ? `${tip}\n${line}` : line
    if (next.length > TRAY_TIP_MAX) break
    tip = next
  }
  return tip
}

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`逾時 ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

module.exports = { createTrayIcon, tipText }
