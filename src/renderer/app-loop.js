'use strict'

/*
 * 桌面上的吉祥物（index.html）：尺寸（視窗、工具列、活動範圍）、主迴圈（frame）、回報吉祥物附近的範圍給主程序
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 尺寸

function mascotDef() {
  const def = MASCOT_DEFS[config.mascot]
  return def && def.draw ? def : MASCOT_DEFS.crab // 畫法沒載入成功就退回螃蟹，不會整個畫面空白
}

/** 用小鳥那套動作（飛行）的吉祥物。 */
function isFlyer() {
  return mascotDef().engine === 'fly'
}

/** 用綠蠵龜那套動作（岸上爬、淺水裡游、整個畫面時游泳）的吉祥物。 */
function isSwimmer() {
  return mascotDef().engine === 'swim'
}

/** 走幾 px 算一個步伐週期（scale = 1 時）。螃蟹是小碎步，大型動物步伐長，手腳才不會擺得像在抖。 */
function strideOf() {
  return mascotDef().stride || STRIDE
}

/** 移動速度倍率：動物本身的快慢，衝刺時再加快。 */
function speedFactor() {
  const def = mascotDef()
  return (def.speed || 1) * (actor.running && def.run ? def.run.boost : 1)
}

function halfW() {
  return mascotDef().halfW * config.scale
}

function topH() {
  return mascotDef().top * config.scale
}

/**
 * 可以在整個畫面活動（每種吉祥物共用的開關）：主程序把視窗蓋滿整台螢幕才算，
 * 切換途中視窗還沒換好時仍照工具列模式。拖曳中視窗會展開成所有螢幕，這時看設定。
 * 新增動物時，在 step() 裡依這個判斷分成「工具列」與「整個畫面」兩種動作即可。
 */
function roamFree() {
  return freeLayout || (expanded && canRoam())
}

/**
 * 這隻能不能在整個畫面活動：設定有開，而且不是沒有爬牆圖的造型包走路型（主程序的 freeRoam 也是這樣判斷）。
 * 拖曳時視窗會暫時蓋滿所有螢幕，這時候要跟主程序一致，不然丟出去照「整個畫面」的方式飛，放開後視窗縮回工具列，位置就被重設了。
 */
function canRoam() {
  return !!config.roamScreen && !mascotDef().noRoam
}

function groundY() {
  return cur.ground
}

function feetY() {
  return groundY() - actor.lift
}

/** 主程序重排視窗（換螢幕、展開、收合、切換飛行範圍）：保持吉祥物在螢幕上的位置不變。 */
function applyLayout(l) {
  const first = !displays.length
  const feetScreenX = winOrigin.x + actor.x
  const feetScreenY = winOrigin.y + feetY()
  // 視窗搬動了：水花、泡泡、淺水這些用視窗座標記的東西也要跟著換算，不然會瞬間跳到別的地方
  const shiftX = winOrigin.x - l.originX
  const shiftY = winOrigin.y - l.originY
  for (const p of turtle.particles) {
    p.x += shiftX
    p.y += shiftY
  }
  turtle.waterX += shiftX
  winOrigin = { x: l.originX, y: l.originY }
  displays = l.displays
  expanded = l.expanded
  freeLayout = !!l.free
  home = displays.find((d) => d.id === l.homeId) || displays[0]
  resize(l.width, l.height)

  const x = feetScreenX - winOrigin.x
  const y = feetScreenY - winOrigin.y
  const at = displays.find((d) => x >= d.left && x < d.right && y >= d.top && y <= d.bottom)
  const fits = y - topH() >= 0 // 頭還在視窗裡（從整個螢幕切回工具列時，飛太高的小鳥就放不下了）
  // 彩蛋的劇情進行中：位置照劇本（可能在畫面外準備走進來、在工具列底下等著被夾上來），只換算座標、不要拉回地面
  const scripted = !!(feast || (scene && scene.hold))
  if (!first && scripted) {
    cur = at || home
    actor.x = x
    actor.lift = cur.ground - y
  } else if (!first && at && fits && (expanded || at === home)) {
    cur = at
    actor.x = x
    actor.lift = Math.max(0, cur.ground - y)
  } else {
    // 原本的位置不在新視窗裡（例如從選單換螢幕）：回到該螢幕中央（客人站在分給牠的那一段）
    cur = home
    actor.x = home.left + (home.right - home.left) * (GUEST ? GUEST_SLOT : 0.5)
    actor.lift = 0
    actor.vy = 0
    if (isFlyer()) landOn(groundPerch(), actor.x)
    if (isSwimmer()) {
      turtle.mode = 'land'
      turtle.water = 0
    }
  }
  if (isFlyer() && bird.mode === 'fly' && bird.target) bird.target = null // 範圍變了，重新挑目標
  if (isSwimmer()) turtle.target = null
  // 版面變了，螃蟹原本貼著的邊可能已經不一樣：先放手掉下去，落地時重新貼上
  if (crawlFree() && crawl.mode !== 'held' && !scripted) crawlFall(0, 0)

  // 新版面到了：馬上畫在正確的位置，不要等下一格
  if (!first) {
    const now = performance.now()
    render(now)
    lastRenderKey = renderKey(now)
    updateLabel() // 標籤也先移到新位置，再一起顯示
  }
  endRelayout()
}

/**
 * 請主程序展開或收合視窗。視窗大小一變，Windows 會先把「上一張畫面」貼在新的範圍上，
 * 等我們畫出新的一張才換掉；那一瞬間吉祥物就會閃到別的位置（例如左邊螢幕的左上角）。
 * 所以先把畫面清空、等清空的這一張真的送上螢幕（下下一個畫面），才請主程序改大小；
 * 新版面送到後再照新的座標畫。萬一版面沒送來，過一下也會自己恢復。
 */
let layoutPending = false
let layoutPendingTimer = null

function relayout(send) {
  layoutPending = true
  // 數值標籤不是畫在畫布上的，要另外藏；用 class 立刻藏起來，不跑淡出動畫
  document.body.classList.add('relayout')
  ctx.clearRect(0, 0, viewW, viewH)
  lastBox = null
  lastRenderKey = ''
  clearTimeout(layoutPendingTimer)
  layoutPendingTimer = setTimeout(() => {
    endRelayout()
    resize()
  }, 500)
  // 展開與收合都走同一條延遲，送出的順序才會跟呼叫的順序一樣
  requestAnimationFrame(() => requestAnimationFrame(send))
}

function endRelayout() {
  layoutPending = false
  clearTimeout(layoutPendingTimer)
  document.body.classList.remove('relayout')
}

function setExpanded(value) {
  if (value === expanded) return // 主程序也會忽略，不會有新版面送來
  // 先當作已經展開：很快放開時，放開的流程才知道要請主程序收回去
  expanded = value
  relayout(() => window.crabAPI.setExpanded(value))
}

function dropOnDisplay(id) {
  relayout(() => window.crabAPI.dropOnDisplay(id))
}

function displayAt(x, y) {
  const inside = displays.find((d) => x >= d.left && x < d.right && y >= d.top && y < d.bottom)
  if (inside) return inside
  // 在螢幕之間的空隙或外面：挑水平距離最近的
  let best = displays[0] || home
  let bestDist = Infinity
  for (const d of displays) {
    const dist = x < d.left ? d.left - x : x >= d.right ? x - d.right : 0
    if (dist < bestDist) { best = d; bestDist = dist }
  }
  return best
}

function resize(w, h) {
  viewW = w || window.innerWidth
  viewH = h || window.innerHeight
  if (!displays.length) home = cur = { id: null, left: 0, right: viewW, top: 0, bottom: viewH, ground: viewH }
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(viewW * dpr)
  canvas.height = Math.round(viewH * dpr)
  canvas.style.width = `${viewW}px`
  canvas.style.height = `${viewH}px`
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  lastBox = null
  lastRenderKey = '' // 畫布被清空了，下一格一定要重畫
  actor.x = Math.min(actor.x, cur.right - halfW())
}

// ---------------------------------------------------------------- 主迴圈

/**
 * 省 GPU：透明視窗每畫一格，Windows 就要把整片視窗重新合成到桌面上（整個畫面模式時是整台螢幕），
 * 內建顯示卡用 60 格會吃掉一成以上的 GPU。所以
 *   1. 有在動時每秒 30 格就夠順，閒著（坐著、停著、只剩眨眼）時降到每秒 12 格
 *   2. 這一格畫出來跟上一格一樣的話就整格跳過，什麼都不送給 Windows
 */
const FPS_ACTIVE = 30
const FPS_IDLE = 12
let lastRenderKey = ''

function frame(now) {
  requestAnimationFrame(frame)
  const elapsed = (now - lastT) / 1000
  const fps = isAnimating() ? FPS_ACTIVE : FPS_IDLE
  if (elapsed < 1 / fps - 0.004) return
  const dt = Math.min(0.12, elapsed) // 視窗被凍結後不要瞬移
  lastT = now

  step(dt)
  const key = renderKey(now)
  if (!layoutPending && key !== lastRenderKey) {
    render(now)
    lastRenderKey = key
  }
  // 吉祥物從靜止的游標底下走開時不會有 mousemove，要自己檢查，不然整片視窗會一直擋著滑鼠
  if (hovering && !drag && lastMouse) setHover(overMascot(lastMouse.x, lastMouse.y))
  reportHotZone(now)
}

// ---------------------------------------------------------------- 吉祥物附近的範圍

// 主程序只在游標靠近吉祥物時才轉送滑鼠移動（不然其他程式按鈕上的游標會箭頭、手指一直閃，見 main.js 的
// applyPassThrough），所以要定期告訴它吉祥物在螢幕上的哪裡。NEAR 是往外多留多少（乘上 scale），
// 主程序 0.1 秒讀一次游標，留寬一點才來得及在游標碰到吉祥物前開始轉送。
const NEAR = 90
let hotZoneSent = ''
let hotZoneAt = 0

/** 吉祥物附近的範圍（視窗座標）。 */
function hotZoneLocal() {
  const m = NEAR * config.scale
  if (crawlFree()) {
    const c = crawlCenter()
    const r = Math.max(halfW(), topH()) + m
    return { x1: c.x - r, y1: c.y - r, x2: c.x + r, y2: c.y + r }
  }
  const feet = feetY() - (isFlyer() ? bird.hopY : 0)
  return { x1: actor.x - halfW() - m, y1: feet - topH() - m, x2: actor.x + halfW() + m, y2: feet + m * 0.5 }
}

function inHotZone(p) {
  const z = hotZoneLocal()
  return p.x >= z.x1 && p.x <= z.x2 && p.y >= z.y1 && p.y <= z.y2
}

/** 有變（移動超過幾 px）才送，最多 0.1 秒一次；客人（測試用的其他動物）不用。 */
function reportHotZone(now) {
  if (GUEST || !window.crabAPI.setHotZone || now - hotZoneAt < 100) return
  hotZoneAt = now
  const z = hotZoneLocal()
  const s = {
    x1: Math.round(winOrigin.x + z.x1), y1: Math.round(winOrigin.y + z.y1),
    x2: Math.round(winOrigin.x + z.x2), y2: Math.round(winOrigin.y + z.y2),
  }
  const key = `${s.x1 >> 3},${s.y1 >> 3},${s.x2 >> 3},${s.y2 >> 3}`
  if (key === hotZoneSent) return
  hotZoneSent = key
  window.crabAPI.setHotZone(s)
}

/** 現在有沒有明顯的動作（移動、飛行、掉落、跟著時間動的動畫）；沒有的話用閒置的格數就好。 */
function isAnimating() {
  const load = clamp(metrics.load || 0, 0, 100)
  if (drag || actor.speed > 3 || load >= 70 || bubbles.length) return true // 70% 以上會冒汗、冒熱氣
  if (eggAnimating()) return true // 頭暈的星星、滾走、甩掉的螯
  if (typing.k > 0 || typing.poof > 0 || typing.glyphs.length) return true // 拍鍵盤、噴出來的字
  if (play.on || play.fx.length) return true // 跟滑鼠玩、撲到游標的「啪」
  if (rpgFx.length) return true // 冒險模式的提示（升級的星星、寶箱、轉生的光）
  if ((sleep.k > 0 && sleep.k < 1) || sleep.poof > 0) return true // 正在睡著、醒來，小床變出來、收起來（睡著之後用閒置的格數）
  if (feast || scene || (roe && (roe.drop > 0 || roe.hatchT))) return true // 彩蛋的劇情、魚卵在沉、在孵化
  if (Math.abs(actor.vx) > 5 || actor.tumble) return true // 被丟出去後在地上滑、還沒翻正
  if (foods.some((f) => f.id === null && !f.landed)) return true // 食物在往下掉
  if (isSwimmer()) {
    // 在水裡時波浪一直在動；在岸上停著就不用
    return turtle.water > 0.01 || turtle.particles.length > 0 || turtle.mode !== 'land' || turtle.flinch > 0
  }
  if (isFlyer()) {
    if (bird.mode === 'fly' || bird.hopY > 0 || bird.squash > 0 || bird.spread > 0.05) return true
    return ['walk', 'hop', 'peck', 'flutter', 'stretch'].includes(bird.act)
  }
  if (crawl.eatT > 0) return true // 咀嚼
  if (actor.ballK > 0 && actor.ballK < 1) return true // 正在捲起來或打開
  return crawlFree() ? crawl.mode !== 'walk' : actor.lift > 0
}

/**
 * 這一格會畫成什麼樣子的摘要：位置、姿勢、角度等四捨五入後串起來。
 * 跟上一格一樣就代表畫面沒變，可以不畫。跟著時間動的動畫在有動作時才把時間算進去。
 */
function renderKey(now) {
  const q = (v, k) => Math.round(v * k)
  const load = clamp(metrics.load || 0, 0, 100)
  const parts = [
    config.mascot, config.scale, viewW, viewH,
    q(actor.x, 2), q(feetY(), 2), q(actor.phase, 12), q(actor.blink, 10), q(actor.look, 20), q(actor.lookY, 20), actor.dir,
    Math.round(load), // 螃蟹的顏色、臉紅都跟著負載
  ]
  if (isSwimmer()) {
    parts.push(turtle.mode, q(turtle.water, 20), q(turtle.tilt, 30), q(turtle.flinch, 20), turtle.particles.length)
  } else if (isFlyer()) {
    parts.push(bird.mode, q(bird.flap, 12), q(bird.spread, 20), q(bird.tilt, 30), q(bird.look, 20), q(bird.headTilt, 20),
      q(bird.peck, 20), q(bird.stretch, 20), q(bird.fluff, 20), q(bird.squash, 20), q(bird.hopY, 2), q(bird.loop, 20), q(bird.tailSwing, 20))
  } else {
    parts.push(crawlPose(), wallSide(), q(crawl.angle, 30), q(crawl.nx, 10), q(crawl.ny, 10), q(actor.ballK, 40), q(actor.tumble, 30))
  }
  for (const f of drawableFoods()) parts.push(q(f.x, 2), q(f.y, 2))
  if (roe) parts.push('roe', q(toWX(roe.sx), 2)) // 魚卵出現、消失、視窗換位置時要重畫
  parts.push(holiday() || '') // 節日開始、結束時換帽子
  if (foods.length) parts.push(Math.floor(now / 80)) // 食物偶爾會閃一下
  if (sleep.k > 0) parts.push('zzz', Math.floor(now / 80)) // 睡覺時頭上的 Zzz 慢慢飄
  for (const b of bubbles) parts.push(q(b.x, 2), q(b.y, 2))
  if (isAnimating()) parts.push(Math.floor(now / 30)) // 冒汗、咀嚼、塵土、速度線這些跟著時間動
  return parts.join(',')
}

function step(dt) {
  const load = clamp(metrics.load || 0, 0, 100)
  updateBlink(dt)
  stepEggs(dt)
  stepRoe(dt)
  stepTyping(dt)
  stepSleep(dt)
  stepPlay(dt)
  stepRpgFx(dt)
  if (feast || (scene && scene.hold)) {
    // 彩蛋的劇情（黑熊吃鮭魚、動物之間的互動）：照劇本走，平常的動作先停
    if (feast) stepFeast(dt)
    else stepScene(dt)
    updateLabel()
    updateSpeech()
    return
  }
  if (scene) stepScene(dt) // 劇情的後半段：客人自己離開，吉祥物照常活動
  // actor.vx / spin / tumble 只有在工具列上爬的時候用；換了角色或模式就歸零，免得一直判定為「有在動」
  if (isFlyer() || isSwimmer() || crawlFree()) actor.vx = actor.spin = actor.tumble = 0
  if (isSwimmer()) stepSwim(dt, load)
  else if (isFlyer()) stepFly(dt, load)
  else {
    // 負載高時改用衝刺（有設定 run 的動物才有）
    const run = mascotDef().run
    if (!run) actor.running = false
    else if (load >= run.on) actor.running = true
    else if (load < run.off) actor.running = false
    if (actor.curl > 0) actor.curl -= dt
    stepCrawl(dt, load)
    if (mascotDef().curl) {
      const ball = BALL_POSES.includes(crawlPose()) || (sleep.on && sleepDef().pose === 'curl') // 捲成球睡覺
      actor.ballK = approach(actor.ballK, ball ? 1 : 0, dt / CURL_TIME)
    }
    if (mascotDef().food) updateFood(dt)
    // 走路時臉轉向前進方向，停下來或爬牆時慢慢轉回正面（螃蟹的畫法不看這個）；停在牆上時東張西望
    const pose = crawlPose()
    let facing = (pose === 'walk' || pose === 'run') && actor.speed > 5 ? actor.dir : 0
    // 扒著牆時臉稍微朝牆，往上爬就抬頭、往下爬就低頭
    let facingY = 0
    const fy = feetY()
    if (mascotDef().climber && wallSide()) {
      facing = wallSide() * 0.35
      if (actor.speed > 5 && Math.abs(fy - actor.lastY) > 0.05) facingY = fy < actor.lastY ? -1 : 1
    }
    actor.lastY = fy
    if (crawl.peek && crawlFree()) facing = Math.sin(performance.now() / 450)
    actor.look = approach(actor.look, facing, dt * 5)
    actor.lookY = approach(actor.lookY, facingY, dt * 4)
    if (play.on) playLook(dt) // 跟滑鼠玩：盯著游標
  }
  updateBubbles(dt, load)
  updateLabel()
  updateSpeech()
}

function stepCrawl(dt, load) {
  if (crawlFree()) {
    stepCrawlFree(dt, load)
    return
  }
  const scale = config.scale
  const margin = halfW() + 6

  // 被抓住或在空中：不走路，腳亂蹬
  if (drag && drag.moved) {
    actor.speed = 0
    actor.phase += dt * 16
    return
  }
  if (actor.lift > 0) {
    actor.vy += GRAVITY * dt
    actor.lift -= actor.vy * dt
    // 被丟出去的水平速度：拋物線飛出去，撞到螢幕兩側或頂端就彈回來
    actor.x += actor.vx * dt
    if (actor.x < cur.left + margin) { actor.x = cur.left + margin; actor.vx = Math.abs(actor.vx) * 0.5; actor.spin *= -0.6 }
    if (actor.x > cur.right - margin) { actor.x = cur.right - margin; actor.vx = -Math.abs(actor.vx) * 0.5; actor.spin *= -0.6 }
    const maxLift = groundY() - Math.max(cur.top, 0) - topH()
    if (actor.lift > maxLift) { actor.lift = maxLift; actor.vy = Math.abs(actor.vy) * 0.3 }
    actor.tumble += actor.spin * dt
    actor.speed = 0
    actor.phase += dt * 16
    if (actor.lift <= 0) {
      actor.lift = 0
      // 落地時小彈一下，速度太小就直接站穩；水平速度被地面磨掉一些，剩下的滑一段
      actor.vy = actor.vy > 500 ? -actor.vy * 0.22 : 0
      if (actor.vy < 0) actor.lift = 0.01
      actor.vx *= 0.6
      actor.spin *= 0.4
      actor.pause = 0.5
      // 完全站穩後，把視窗從「涵蓋所有螢幕」縮回這一台螢幕的底部，之後就固定在這台移動
      if (actor.lift === 0 && expanded) dropOnDisplay(cur.id)
    }
    return
  }
  // 落地後翻正；還有被丟出去的水平速度就在地上滑一段，慢慢停下來
  actor.tumble = approachAngle(actor.tumble, 0, dt * 8)
  actor.spin = 0
  if (Math.abs(actor.vx) > 5) {
    actor.x += actor.vx * dt
    actor.vx = approach(actor.vx, 0, 1600 * scale * dt)
    if (actor.x < cur.left + margin) { actor.x = cur.left + margin; actor.vx = Math.abs(actor.vx) * 0.5 }
    if (actor.x > cur.right - margin) { actor.x = cur.right - margin; actor.vx = -Math.abs(actor.vx) * 0.5 }
    actor.speed = 0
    return
  }
  actor.vx = 0
  if (rolling()) {
    // 連點後捲成球往反方向滾走（彩蛋），碰到螢幕邊就彈回來
    actor.speed = approach(actor.speed, ROLL_SPEED * scale, dt * 1200 * scale)
    const dx = actor.speed * actor.dir * dt
    actor.x += dx
    if (actor.x < cur.left + margin) { actor.x = cur.left + margin; actor.dir = 1 }
    if (actor.x > cur.right - margin) { actor.x = cur.right - margin; actor.dir = -1 }
    actor.phase += (Math.abs(dx) / (strideOf() * scale)) * Math.PI * 2
    return
  }
  if (curled() || fainted() || stayPut()) {
    actor.speed = 0
    return
  }

  // 目標速度：負載越高越快，用次方讓低負載那一段的變化也看得出來
  const targetSpeed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.pow(load / 100, 1.2)) * speedFactor()

  // 低負載時螃蟹會走走停停；高負載時完全沒空休息
  if (actor.pause > 0) {
    actor.pause -= dt
    actor.speed += (0 - actor.speed) * Math.min(1, dt * 6)
  } else {
    actor.speed += (targetSpeed - actor.speed) * Math.min(1, dt * 2.5)
    const idleChance = load < 25 ? 0.09 : load < 55 ? 0.02 : 0
    if (idleChance > 0 && Math.random() < idleChance * dt * 10) {
      actor.pause = 0.6 + Math.random() * 2.2
    }
    // 偶爾自己轉向，才不會像一顆來回彈的球
    if (Math.random() < 0.12 * dt) actor.dir *= -1
  }
  if (egg.dizzy > 0) {
    // 頭暈：走得慢、一直搞錯方向
    actor.speed = Math.min(actor.speed, 40 * scale)
    if (Math.random() < 1.5 * dt) actor.dir *= -1
  }

  const dx = actor.speed * actor.dir * dt
  actor.x += dx

  if (actor.x < cur.left + margin) {
    actor.x = cur.left + margin
    actor.dir = 1
  } else if (actor.x > cur.right - margin) {
    actor.x = cur.right - margin
    actor.dir = -1
  }

  // 步伐週期綁在實際位移上：跑越快腳動越快，慢下來也不會滑步
  actor.phase += (Math.abs(dx) / (strideOf() * scale)) * Math.PI * 2 + dt * 1.1
}
