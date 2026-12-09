'use strict'

/*
 * 桌面上的吉祥物（index.html）：滑鼠（戳、拖、甩、命中判定）、主程序來的資料，最後開始主迴圈。
 * 事件和主程序的訊息都在這個檔案最後才註冊：前面的檔案都載入好了才會收到。
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 滑鼠

// 視窗預設整片穿透（工具列和其他視窗才點得到），只有游標壓在吉祥物身上時才短暫接管。
const HIT_PAD = 6 // 判定範圍往外多放幾 px（乘上 scale），移動中的吉祥物比較抓得到

function overMascot(px, py) {
  const pad = HIT_PAD * config.scale
  if (crawlFree()) {
    const c = crawlCenter()
    const r = Math.max(halfW(), topH() * 0.5) * 0.85 + pad
    return Math.abs(px - c.x) <= r && Math.abs(py - c.y) <= r
  }
  const feet = feetY() - (isFlyer() ? bird.hopY : 0)
  const hw = halfW() + pad
  const top = feet - topH() - pad
  return px >= actor.x - hw && px <= actor.x + hw && py >= top && py <= feet + 4
}

function setHover(over) {
  if (play.on) over = false // 跟滑鼠玩的時候整片穿透，撲到游標底下也不會擋住點擊
  if (over === hovering) return
  hovering = over
  window.crabAPI.setInteractive(over)
  document.body.classList.toggle('hot', over)
}

const EDGE = 40 // 游標離視窗邊緣這麼近，而且那一側有別台螢幕，就當作要拖過去

function nearEdge(px, py) {
  // 只看外面有螢幕的那幾邊；例如往下拖到工具列上不算
  return (px < EDGE && displays.some((d) => d.right <= 0)) ||
    (px > viewW - EDGE && displays.some((d) => d.left >= viewW)) ||
    (py < EDGE && displays.some((d) => d.bottom <= 0)) ||
    (py > viewH - EDGE && displays.some((d) => d.top >= viewH))
}

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || !overMascot(e.clientX, e.clientY)) return
  if (feast || (scene && scene.hold)) return // 彩蛋的劇情中不能抓
  drag = {
    startX: e.clientX,
    startY: e.clientY,
    // 螃蟹可能倒掛或貼在牆上：被抓起來時轉正，讓游標抓在身體中間
    dx: crawlFree() ? 0 : e.clientX - actor.x,
    dy: crawlFree() ? -topH() * 0.5 : e.clientY - feetY(),
    moved: false,
    trail: [],             // 最近的游標位置 { x, y, t }，放開時算丟出去的速度
  }
  resetShake()
})

const THROW_WINDOW_MS = 100 // 用放開前多久的游標軌跡算丟出去的速度
const THROW_MIN = 150       // 比這個慢（px/s）就當成輕輕放下
const THROW_MAX = 2800      // 丟出去的速度上限（px/s），甩太大力也不會飛出天際

/** 放開時游標的速度（px/s）：看最後 0.1 秒的軌跡；放開前已經停住的話就是 0。 */
function throwVelocity(trail) {
  const now = performance.now()
  const recent = trail.filter((p) => now - p.t <= THROW_WINDOW_MS)
  if (recent.length < 2) return { vx: 0, vy: 0 }
  const a = recent[0]
  const b = recent[recent.length - 1]
  const dt = (b.t - a.t) / 1000
  if (dt < 0.012) return { vx: 0, vy: 0 }
  let vx = (b.x - a.x) / dt
  let vy = (b.y - a.y) / dt
  const v = Math.hypot(vx, vy)
  if (v < THROW_MIN) return { vx: 0, vy: 0 }
  if (v > THROW_MAX) {
    vx *= THROW_MAX / v
    vy *= THROW_MAX / v
  }
  return { vx, vy }
}

let lastRealMove = -Infinity // 上一次收到真的 mousemove 的時間（主程序讀游標位置的備案要不要用，看這個）
window.addEventListener('mousemove', (e) => {
  lastRealMove = performance.now()
  lastMouse = { x: e.clientX, y: e.clientY }
  if (drag) {
    if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_THRESHOLD) {
      drag.moved = true
      actor.vy = 0
      actor.pause = 0
      if (isFlyer()) bird.hopY = 0
      if (crawlFree()) {
        crawl.mode = 'held'
        crawl.nx = 0
        crawl.ny = -1
      }
    }
    // 視窗要展開成涵蓋所有螢幕，才能拖到別台或抬得很高。展開時吉祥物會消失一下下，
    // 所以視窗本來就蓋滿整台螢幕時，拖到螢幕邊緣（要往別台去）才展開
    if (drag.moved && !expanded && (!freeLayout || nearEdge(e.clientX, e.clientY))) setExpanded(true)
    // 視窗正在展開：游標座標已經是新視窗的，但版面還是舊的，算出來的位置會跳；等版面到了再跟上
    if (drag.moved) {
      trackShake(e.clientX) // 拖著用力甩（彩蛋）
      const now = performance.now()
      // 用螢幕座標：拖曳中視窗可能展開成涵蓋所有螢幕，視窗座標會在那一下跳掉，算出來的速度會暴衝
      drag.trail.push({ x: e.screenX, y: e.screenY, t: now })
      while (drag.trail.length > 2 && now - drag.trail[0].t > THROW_WINDOW_MS * 2) drag.trail.shift()
    }
    if (drag.moved && !layoutPending) {
      const margin = halfW() + 6
      const x = clamp(e.clientX - drag.dx, margin, viewW - margin)
      // 頭頂最高抬到視窗頂端；吉祥物在哪台螢幕上，就以那台的工具列上緣當地面
      const top = topH() + 4
      const rawFeet = Math.max(top, e.clientY - drag.dy)
      actor.x = x
      cur = displayAt(x, rawFeet)
      actor.lift = Math.max(0, cur.ground - rawFeet)
    }
    return
  }
  setHover(overMascot(e.clientX, e.clientY))
})

// 放開後：螃蟹自由落體到工具列上緣；小鳥拍拍翅膀自己飛走
window.addEventListener('mouseup', (e) => {
  if (!drag) return
  suppressClick = drag.moved
  const moved = drag.moved
  const v = throwVelocity(drag.trail)
  drag = null
  if (!moved) return
  if (egg.shaken) shakeOff()
  // 落在螢幕邊緣或縫隙時，收進所在螢幕的範圍內
  const margin = halfW() + 6
  actor.x = clamp(actor.x, cur.left + margin, cur.right - margin)
  // 丟出去：帶著放開時游標的速度，照拋物線飛；往上甩的話貼在地上也會飛起來
  const thrown = v.vx !== 0 || v.vy !== 0
  const launch = v.vy < 0
  // 翻滾的角速度跟著水平速度，甩越快轉越快
  const spin = clamp(v.vx * 0.006, -12, 12)
  if (isSwimmer()) {
    if (swimFree()) {
      // 整個畫面就是海：放開就從那裡繼續游，丟出去的話先順著方向滑一段（水的阻力比較大，速度打個折）
      turtle.mode = 'swim'
      turtle.target = null
      turtle.vx = v.vx * 0.5
      turtle.vy = v.vy * 0.5
      if (expanded) dropOnDisplay(cur.id)
    } else if (actor.lift <= 0 && !launch) {
      actor.lift = 0
      turtle.mode = 'land'
      if (expanded) dropOnDisplay(cur.id)
    } else {
      turtle.mode = 'fall' // 掉下去，落進淺水裡
      actor.vy = v.vy
      turtle.vx = v.vx
      actor.lift = Math.max(actor.lift, 0.01)
    }
  } else if (crawlFree()) {
    // 放開就往下掉（丟出去的話照拋物線飛），落在第一個碰到的視窗頂端或工具列上
    crawlFall(v.vx, v.vy)
    crawl.spin = spin
    if (expanded) dropOnDisplay(cur.id)
  } else if (isFlyer()) {
    if (actor.lift <= 0 && !launch) {
      actor.lift = 0
      landOn(groundPerch(), actor.x)
      if (expanded) dropOnDisplay(cur.id)
    } else {
      bird.mode = 'fly'
      bird.target = null
      bird.flightT = 0
      bird.route = canRoam() ? 1 : 0
      bird.vx = v.vx
      bird.vy = v.vy
      bird.thrownT = thrown ? 0.7 : 0
      actor.lift = Math.max(actor.lift, 0.01)
      // 到處飛的時候整台螢幕都是範圍，放開就可以把視窗縮回這台螢幕
      if (expanded && canRoam()) dropOnDisplay(cur.id)
    }
  } else {
    actor.vx = v.vx
    actor.vy = v.vy
    actor.spin = spin
    if (launch) actor.lift = Math.max(actor.lift, 0.01)
    if (actor.lift <= 0) {
      actor.lift = 0
      actor.vy = 0
      if (expanded) dropOnDisplay(cur.id) // 直接放在地上（往旁邊甩的話在地上滑一段），不用等下墜
    }
  }
  setHover(overMascot(e.clientX, e.clientY))
})

window.addEventListener('click', (e) => {
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (!overMascot(e.clientX, e.clientY)) return
  if (feast || (scene && scene.hold)) return // 彩蛋的劇情中不理會點擊
  if (holiday() === 'newyear') popEnvelope(e.clientX, e.clientY) // 春節：點一下跳出紅包
  if (fainted()) {
    pinned = !pinned // 累倒了戳也不會跑，只切換數值標籤
    return
  }
  if (typingNow()) {
    // 拍鍵盤拍到一半被戳：鍵盤收掉，照平常一樣嚇一跳跑走，一陣子內不會再拿出來
    stopTyping(true)
    typing.cooldown = TYPE_COOLDOWN
  }
  if (sleepingNow()) {
    // 睡覺時被戳：嚇醒，照平常一樣跑走
    sleep.idle = 0
    wakeUp(true)
  }
  // 連點的話取消雙擊排好的「打開設定」，不然點一點設定視窗就跳出來了
  if (settingsTimer) {
    clearTimeout(settingsTimer)
    settingsTimer = null
  }
  if (countClick()) {
    dizzyFromClicks(e.clientX) // 連點 5 下（彩蛋）
    return
  }
  pinned = !pinned
  lastPokeAt = performance.now()
  if (isFlyer()) {
    // 被戳到會嚇一跳飛走
    takeOff(e.clientX)
    return
  }
  if (isSwimmer()) {
    startleSwimmer(e.clientX)
    return
  }
  if (mascotDef().curl) {
    // 被戳到捲成一顆球
    curlUp()
    return
  }
  if (crawlFree()) {
    crawl.move *= -1
    crawl.mission = null
    crawl.boost = 1.2
    actor.pause = 0
    return
  }
  // 被戳到會嚇一跳，往反方向跑掉
  actor.dir *= -1
  actor.pause = 0
  actor.speed = Math.max(actor.speed, 140)
})

// 雙擊打開設定：等一下才開，這段時間內又點了（在連點）就取消
let settingsTimer = null
window.addEventListener('dblclick', (e) => {
  if (!overMascot(e.clientX, e.clientY)) return
  // 正在連點（0.6 秒內點了三下以上，或剛觸發完頭暈）
  const now = performance.now()
  if (egg.clicks.filter((t) => now - t < 600).length > 2 || now - egg.dizzyAt < 1000) return
  clearTimeout(settingsTimer)
  settingsTimer = setTimeout(() => {
    settingsTimer = null
    window.crabAPI.openSettings()
  }, 350)
})

window.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  if (overMascot(e.clientX, e.clientY)) window.crabAPI.showMenu()
})

// 游標直接離開視窗範圍時不會再有 mousemove，要在這裡把接管狀態還回去
document.addEventListener('mouseleave', () => {
  if (drag) {
    // 拖到視窗外就當作放開，不然會一直卡在被抓住的狀態
    suppressClick = false
    drag = null
  }
  lastMouse = null
  setHover(false)
})

// ---------------------------------------------------------------- 主程序來的資料

// 主程序定期讀到的游標位置（離開視窗範圍時是 null）：前景是系統管理員權限的視窗時收不到 mousemove，
// 靠這個發現游標移到吉祥物上、也靠這個發現游標離開
let pollOnly = 0 // 連續收到幾次「游標在動」卻沒有真的滑鼠事件
window.crabAPI.onCursor((pos) => {
  if (drag) return
  const now = performance.now()
  // 游標在視窗裡一直動、卻好一陣子沒收到真的滑鼠事件：滑鼠鉤子大概被 Windows 拿掉了（例如睡眠恢復後），
  // 請主程序重新接好（系統管理員權限的視窗在前景時也會這樣，重新接一次無害，主程序會限制頻率）
  // 游標離吉祥物很遠時本來就不轉送滑鼠移動（見 reportHotZone），收不到是正常的，不用重接
  if (pos && !hovering && inHotZone(pos) && now - lastRealMove > 1500) {
    if (++pollOnly >= 8) {
      pollOnly = 0
      window.crabAPI.refreshMouse()
    }
  } else {
    pollOnly = 0
  }
  // 最近有收到真的滑鼠事件就不用它：主程序讀的位置可能比較舊，剛移到吉祥物身上就停住按下去時，
  // 舊位置會把穿透打開，那一下就按到後面去了（有時候拖不動）。收不到滑鼠事件時才靠它
  if (now - lastRealMove < 400) return
  lastMouse = pos
  setHover(!!pos && overMascot(pos.x, pos.y))
})

// 主程序重新接好滑鼠（睡眠恢復之後）：視窗已經改回穿透，這邊的接管狀態跟著重設
window.crabAPI.onMouseReset(() => {
  hovering = false
  document.body.classList.remove('hot')
  drag = null
  lastMouse = null
})
window.crabAPI.onMetrics((data) => { metrics = data })
// 設定視窗的測試按鈕（開發時才有）：直接觸發彩蛋
window.crabAPI.onEgg((name) => {
  if (name === 'dizzy') dizzyFromClicks(actor.x - actor.dir) // 當作從後面點，往前跑
  else if (name === 'shake') {
    egg.shake.dir = Math.random() < 0.5 ? -1 : 1
    shakeOff()
  } else if (name === 'rest') remindRest(Math.max(1, egg.rests))
  else if (name === 'faint') faintNow() // 負載沒有真的高，躺滿 FAINT_MIN 秒就會爬起來
  else if (name === 'holiday') {
    // 輪流預覽節日：中秋 → 端午 → 春節 → 關閉（強制沒有節日）→ 回到依日期自動
    const i = HOLIDAY_PREVIEW.indexOf(egg.holidayPreview)
    egg.holidayPreview = i + 1 < HOLIDAY_PREVIEW.length ? HOLIDAY_PREVIEW[i + 1] : null
    egg.greeted = undefined // 換了就再說一次節日快樂
    const label = { midautumn: '中秋', dragonboat: '端午', newyear: '春節', off: '關閉' }[egg.holidayPreview] || '依日期自動'
    egg.speechText = `節日預覽：${label}`
    egg.speechT = 3
  } else if (name === 'typing') {
    typing.fakeT = 12 // 假裝一直打字 12 秒（打 5 秒後才拿出鍵盤）
    typing.cooldown = 0
  } else if (name === 'sleep') {
    sleep.fakeT = 15 // 假裝閒置 15 秒（按鍵、戳牠會提早醒來）
  } else if (name === 'play') {
    play.fake = 15 // 假裝在休閒 15 秒，游標有動就開始玩
  }
})
window.crabAPI.onKeys(onKeys)
window.crabAPI.onIdle(onIdle)
window.crabAPI.onLeisure((v) => { leisure = !!v })
window.crabAPI.onPointer(onPointer)
window.crabAPI.onRpgFx(onRpgFx)
window.crabAPI.onConfig((data) => {
  const wasFlyer = isFlyer()
  const wasSwimmer = isSwimmer()
  const wasMascot = config.mascot
  const fishSX = actor.x + winOrigin.x // 換成黑熊之前鮭魚在哪（螢幕座標），彩蛋要用
  config = withGuest({ ...config, ...data })
  // 吉祥物被隱藏時主程序已經把穿透設回去了，這邊的狀態要跟著重置
  if (config.showCrab === false) {
    hovering = false
    document.body.classList.remove('hot')
  }
  if (config.mascot !== wasMascot && play.on) endPlay(PLAY_RETRY) // 換了一隻：正在玩的那隻不玩了
  if (config.mascot !== wasMascot) {
    // 換了一隻：鍵盤是上一隻的；睡覺的話新的那隻自己重新睡（小鳥才會變出小床）
    stopTyping(true)
    const fake = sleep.fakeT
    wakeUp(true)
    sleep.fakeT = fake
  }
  // 從螃蟹換成小鳥：從地上開始
  if (isFlyer() && !wasFlyer) {
    actor.lift = 0
    landOn(groundPerch(), actor.x)
  }
  // 換成游泳類（或從游泳類換走、在游泳類之間換）：綠蠵龜從岸上開始、魚直接在水裡，水花泡泡清掉
  if (isSwimmer() !== wasSwimmer || (isSwimmer() && config.mascot !== wasMascot)) {
    actor.lift = 0
    actor.vy = 0
    turtle.mode = mascotDef().aquatic ? 'water' : 'land'
    turtle.waterX = actor.x
    turtle.timer = rand(6, 12)
    turtle.water = 0
    turtle.tilt = 0
    turtle.particles.length = 0
  }
  // 彩蛋：正在用鮭魚的時候換成黑熊（主程序記下了魚卵）→ 黑熊吃鮭魚；劇情中換成別的就直接結束
  if (wasMascot === 'salmon' && config.mascot === 'bear' && config.salmonEgg && !feast) startFeast(fishSX)
  else if (feast && config.mascot !== 'bear') endFeast()
  // 彩蛋：動物之間的互動（換走的那隻還在原地，跟換上來的那隻演一段）
  if (config.mascot !== wasMascot) {
    if (scene) endScene()
    if (wasMascot === 'spoonbill' && config.mascot === 'crab' && !feast) startScoop(fishSX)
    else if (wasMascot === 'turtle' && config.mascot === 'dolphin' && !feast) startFriends(fishSX)
  }
  syncRoe()
  resize()
})
// 展開／收合時會先收到這個，但正確的大小與座標要等 layout；那時 applyLayout 會自己 resize
window.addEventListener('resize', () => { if (!layoutPending) resize() })
window.crabAPI.onLayout(applyLayout)
window.crabAPI.onPerches((data) => {
  perchesScreen = Array.isArray(data && data.perches) ? data.perches : []
  windowsScreen = Array.isArray(data && data.windows) ? data.windows : []
  trackWindowStillness()
})
window.crabAPI.getLayout().then((l) => { if (l) applyLayout(l) }).catch(() => {})
window.crabAPI.getConfig().then((c) => {
  config = withGuest({ ...config, ...c })
  if (isFlyer()) landOn(groundPerch(), actor.x)
  syncRoe() // 上次還沒孵化的魚卵
}).catch(() => {})

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

resize()
requestAnimationFrame(frame)
