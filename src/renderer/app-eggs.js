'use strict'

/*
 * 桌面上的吉祥物（index.html）：彩蛋：頭暈、甩螯、休息提醒、累倒、節日；黑熊吃鮭魚；動物之間的互動
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 彩蛋

const DIZZY_CLICKS = 5               // 連點幾下會頭暈（點的時候牠會跑走，太多下很難點到）
const DIZZY_WINDOW_MS = 5000         // 要在多久之內點完
const DIZZY_TIME = 4                 // 頭暈幾秒
const ROLL_TIME = 2.2                // 會捲成球的（curl）連點之後捲成球滾走幾秒，停下來才頭暈
const ROLL_SPEED = 300               // 滾走的速度（px/s，乘上 scale）
const SHAKE_TURNS = 6                // 拖著左右甩幾下會頭暈
const SHAKE_WINDOW_MS = 1500         // 要在多久之內甩完
const SHAKE_MIN = 24                 // 一下至少要甩多遠才算（px，乘上 scale）
const CLAW_TIME = 12                 // 甩掉的螯多久之後長好
const CLAW_REGROW = 3                // 最後幾秒慢慢長回來
const REST_EVERY_MS = 60 * 60 * 1000 // 連續開多久提醒休息一次
const FAINT_LOAD = 95                // 負載多高算「滿載」
const FAINT_AFTER = 30               // 滿載撐多久會累倒（秒）
const FAINT_RECOVER_LOAD = 80        // 負載降到多少以下才爬得起來
const FAINT_RECOVER_AFTER = 3        // 降下來之後再等幾秒
const FAINT_MIN = 6                  // 至少躺幾秒
const SPEECH_TIME = 9                // 提醒的對話框顯示幾秒

const egg = {
  clicks: [],          // 最近幾下點擊的時間
  dizzyAt: -Infinity,  // 上一次連點觸發的時間（剛觸發完的雙擊不打開設定）
  dizzy: 0,            // 頭暈的剩餘時間
  rollT: 0,            // 捲成球滾走的剩餘時間
  rollBounced: false,  // 滾到牆邊彈回來了（離開牆邊才重設，免得每格都在彈）
  shake: { x: null, from: 0, dir: 0, turns: [] }, // 拖著甩：上一個位置、這一段從哪開始甩、往哪甩、每次換方向的時間
  shaken: false,       // 這次拖曳甩夠了，放開時頭暈
  claw: null,          // 甩掉、正在飛或掉在地上的螯：{ side, x, y, vx, vy, angle, spin, landed, life }
  clawGone: 0,         // 少一隻螯的剩餘時間
  clawSide: 0,         // 少的是哪一隻（-1 左、1 右）
  startedAt: Date.now(),
  rests: 0,            // 已經提醒過幾次休息
  speechT: 0,          // 對話框還要顯示多久
  speechText: '',
  hotT: 0,             // 負載 95% 以上已經連續多久
  coolT: 0,            // 累倒之後負載降到 80% 以下已經多久
  fainted: false,      // 累倒了
  faintK: 0,           // 倒下去倒到幾成（0 站著 … 1 整個倒下），倒下、爬起來時慢慢變
  faintMin: 0,         // 至少還要躺多久
  holidayPreview: null, // 測試按鈕強制預覽的節日（'off' 是強制沒有節日）
  greeted: null,       // 已經說過「節日快樂」的節日（節日開始時說一次）
  envelopes: [],       // 春節點吉祥物跳出來的紅包：{ x, y, vx, vy, angle, spin, life }
}
const speech = document.getElementById('speech')
const speechState = { visible: null, text: null, transform: null, width: 160 }

/** 記下這一下點擊，5 秒內點滿 5 下就回傳 true。 */
function countClick() {
  const now = performance.now()
  egg.clicks = egg.clicks.filter((t) => now - t < DIZZY_WINDOW_MS)
  egg.clicks.push(now)
  if (egg.clicks.length < DIZZY_CLICKS) return false
  egg.clicks.length = 0
  egg.dizzyAt = now
  return true
}

function startDizzy(t) {
  egg.dizzy = Math.max(egg.dizzy, t)
}

/** 正捲成球滾走（有設定 curl 的動物才會）。 */
function rolling() {
  return egg.rollT > 0 && !!mascotDef().curl
}

/** 連點太多下：頭暈，頭上轉星星、身體歪來歪去。會捲成球的動物先捲成球往點的反方向滾走，停下來才頭暈。 */
function dizzyFromClicks(fromX) {
  if (!mascotDef().curl) {
    startDizzy(DIZZY_TIME)
    return
  }
  const away = actor.x >= fromX ? 1 : -1
  actor.curl = 0
  egg.rollT = ROLL_TIME
  egg.rollBounced = false
  if (crawlFree() && crawl.mode === 'walk' && wallSide()) {
    crawlFall(crawl.nx * 60, 0) // 扒在牆上的話先掉下來，落地再滾
  } else if (crawlFree() && actor.dir !== away) {
    crawl.move *= -1 // 沿著環爬的方向換過來，才會往反方向滾
  }
  actor.dir = away
}

/** 拖著甩：記下左右換方向的次數，1.5 秒內甩滿 6 下（每下夠遠）就算甩夠了。 */
function trackShake(x) {
  const sh = egg.shake
  if (sh.x === null) {
    sh.x = x
    sh.from = x
    return
  }
  const d = Math.sign(x - sh.x)
  if (d && d !== sh.dir) {
    if (sh.dir && Math.abs(sh.x - sh.from) >= SHAKE_MIN * config.scale) {
      const now = performance.now()
      sh.turns = sh.turns.filter((t) => now - t < SHAKE_WINDOW_MS)
      sh.turns.push(now)
      if (sh.turns.length >= SHAKE_TURNS) egg.shaken = true
    }
    sh.dir = d
    sh.from = sh.x
  }
  sh.x = x
}

function resetShake() {
  egg.shake = { x: null, from: 0, dir: 0, turns: [] }
  egg.shaken = false
}

/** 被拖著用力甩，放開之後：頭暈；會掉螯的（螃蟹）還會往最後甩的方向甩飛一隻螯，過一陣子再長回來。 */
function shakeOff() {
  egg.shaken = false
  startDizzy(DIZZY_TIME + 1)
  if (!mascotDef().loseClaw || egg.clawGone > 0) return
  const s = config.scale
  const side = egg.shake.dir || (Math.random() < 0.5 ? -1 : 1)
  egg.clawSide = side
  egg.clawGone = CLAW_TIME
  const c = crawlFree() ? crawlCenter() : { x: actor.x, y: feetY() - topH() * 0.5 }
  egg.claw = {
    side,
    x: c.x + side * 40 * s,
    y: c.y - 20 * s,
    vx: side * rand(180, 260) * s,
    vy: -rand(220, 340) * s,
    angle: 0,
    spin: side * rand(8, 14),
    landed: false,
    life: 5,
  }
}

/** 連續開滿 n 小時：冒出對話框提醒休息，順便做個動作（伸懶腰、跳一下、跳出水面）。 */
function remindRest(hours) {
  egg.speechText = `休息一下吧！已經陪你 ${hours} 小時了`
  egg.speechT = SPEECH_TIME
  const def = mascotDef()
  if (isFlyer()) {
    if (bird.mode === 'perch') {
      bird.act = 'stretch'
      bird.actT = 2.5
      bird.stretchSide = Math.random() < 0.5 ? -1 : 1
    }
  } else if (isSwimmer()) {
    const load = clamp(metrics.load || 0, 0, 100)
    if (turtle.mode === 'water' && !(def.leap && startLeap(load / 100))) splash(actor.x, groundY() - waterDepth(), 10)
  } else if (!crawlFree() && actor.lift <= 0 && !curled() && !def.curl) {
    // 在工具列上開心地跳一下（會捲成球的跳起來會變成球，就不跳了）
    actor.vy = -520 * config.scale
    actor.lift = 0.01
  }
}

// ---- 台灣節日（holiday.js）：春節、端午、中秋自動戴帽子，黑熊的食物換成節日點心，春節點一下會跳出紅包

const HOLIDAY_PREVIEW = ['midautumn', 'dragonboat', 'newyear', 'off'] // 測試按鈕輪流預覽的順序
let holidayCache = { at: -Infinity, kind: null }

/** 今天是什麼節日（每分鐘重新算一次；測試按鈕可以強制預覽）。 */
function holiday() {
  if (egg.holidayPreview) return egg.holidayPreview === 'off' ? null : egg.holidayPreview
  const now = performance.now()
  if (now - holidayCache.at > 60000) {
    holidayCache = { at: now, kind: window.HolidayArt ? window.HolidayArt.holidayOf(new Date()) : null }
  }
  return holidayCache.kind
}

/** 春節點吉祥物：跳出一個紅包，轉著飛起來再掉下去。 */
function popEnvelope(x, y) {
  const s = config.scale
  if (egg.envelopes.length > 12) egg.envelopes.shift()
  // 噴高一點、往兩旁散開，才不會躲在頭上的數值標籤和對話框後面
  egg.envelopes.push({ x, y, vx: rand(-180, 180) * s, vy: -rand(500, 660) * s, angle: 0, spin: rand(-6, 6), life: 1.8 })
}

function stepEnvelopes(dt) {
  for (let i = egg.envelopes.length - 1; i >= 0; i--) {
    const p = egg.envelopes[i]
    p.vy += 900 * config.scale * dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.angle += p.spin * dt
    p.life -= dt
    if (p.life <= 0) egg.envelopes.splice(i, 1)
  }
}

function drawEnvelopes() {
  if (!egg.envelopes.length || !window.HolidayArt) return
  for (const p of egg.envelopes) {
    ctx.save()
    ctx.globalAlpha = Math.min(1, p.life * 2)
    ctx.translate(p.x, p.y)
    window.HolidayArt.drawEnvelope(ctx, config.scale, p.angle)
    ctx.restore()
  }
}

/** 被滿載操到累倒：在牆上、天花板上的先掉下來，之後原地倒下（stepEggs 管什麼時候爬起來）。 */
function faintNow() {
  egg.fainted = true
  egg.faintMin = FAINT_MIN
  egg.coolT = 0
  egg.dizzy = 0
  egg.rollT = 0
  actor.curl = 0
  if (crawlFree() && crawl.mode === 'walk' && (Math.abs(crawl.nx) > 0.7 || crawl.ny > 0.5)) crawlFall(crawl.nx * 60, 0)
}

/** 累倒了（倒下、躺著、正在爬起來都算）：不走動。 */
function fainted() {
  return egg.fainted || egg.faintK > 0.01
}

/** 倒下去的角度：往後倒、側躺；螃蟹和穿山甲翻成肚子朝天，游泳類肚子朝上浮著。 */
function faintAngle() {
  const k = egg.faintK
  if (k <= 0) return 0
  if (isSwimmer() || mascotDef().faintFlip) return Math.PI * k
  return -actor.dir * (Math.PI / 2) * k
}

/** 倒下的樣子：繞著身體中心轉；原點是腳底，跟畫吉祥物時一樣。 */
function applyFaint(c) {
  const a = faintAngle()
  if (!a) return
  if (mascotDef().pack && mascotDef().anims && mascotDef().anims.faint) return // 造型包有倒下的圖
  // 側躺的話，身體的厚度比站著的高度矮：中心要跟著往下移，才會貼著地面躺，不會浮在半空中
  if (!isSwimmer() && !mascotDef().faintFlip) c.translate(0, Math.max(0, topH() * 0.5 - halfW() * 0.65) * egg.faintK)
  c.translate(0, -topH() * 0.5)
  c.rotate(a)
  c.translate(0, topH() * 0.5)
}

/** 累倒時頭上冒的煙（視窗座標，從身體中心往上飄）。 */
function drawFaintSmoke(now) {
  const k = egg.faintK
  if (k <= 0.05) return
  const s = config.scale
  const c = crawlFree() ? crawlCenter() : { x: actor.x, y: feetY() - topH() * 0.5 }
  ctx.save()
  for (let i = 0; i < 3; i++) {
    const t = (now * 0.0006 + i / 3) % 1
    ctx.globalAlpha = (1 - t) * 0.55 * k
    ctx.fillStyle = '#a3a6ad'
    ctx.beginPath()
    ctx.arc(c.x + Math.sin(t * 6 + i * 2) * 7 * s, c.y - topH() * 0.25 - t * 46 * s, (4 + t * 9) * s, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function stepEggs(dt) {
  // 節日開始的時候說一次「節日快樂」
  const kind = holiday()
  if (kind !== egg.greeted) {
    egg.greeted = kind
    if (kind && window.HolidayArt) {
      egg.speechText = window.HolidayArt.greeting(kind)
      egg.speechT = SPEECH_TIME
    }
  }
  stepEnvelopes(dt)

  // 滿載撐太久會累倒，負載降下來一陣子才爬起來（爬起來之後頭暈一下）
  const load = clamp(metrics.load || 0, 0, 100)
  egg.hotT = load >= FAINT_LOAD ? egg.hotT + dt : 0
  if (!egg.fainted && egg.hotT >= FAINT_AFTER) faintNow()
  if (egg.fainted) {
    egg.faintMin -= dt
    egg.coolT = load < FAINT_RECOVER_LOAD ? egg.coolT + dt : 0
    if (egg.faintMin <= 0 && egg.coolT >= FAINT_RECOVER_AFTER) {
      egg.fainted = false
      egg.hotT = 0
    }
  }
  const wasDown = egg.faintK > 0
  egg.faintK = approach(egg.faintK, egg.fainted ? 1 : 0, dt / (egg.fainted ? 0.5 : 0.9))
  if (wasDown && egg.faintK === 0) startDizzy(2)

  if (egg.dizzy > 0) egg.dizzy = Math.max(0, egg.dizzy - dt)
  if (egg.rollT > 0) {
    egg.rollT -= dt
    if (egg.rollT <= 0) {
      egg.rollT = 0
      if (mascotDef().curl) startDizzy(3) // 滾完頭暈
    }
  }
  if (egg.clawGone > 0) egg.clawGone = Math.max(0, egg.clawGone - dt)
  const c = egg.claw
  if (c && !c.landed) {
    c.vy += GRAVITY * dt
    c.x = clamp(c.x + c.vx * dt, cur.left + 10, cur.right - 10)
    c.y += c.vy * dt
    c.angle += c.spin * dt
    if (c.y >= groundY() - 4 * config.scale) {
      c.y = groundY() - 4 * config.scale
      c.landed = true
    }
  } else if (c) {
    c.life -= dt
    if (c.life <= 0) egg.claw = null
  }
  if (Date.now() - egg.startedAt >= (egg.rests + 1) * REST_EVERY_MS) {
    egg.rests++
    remindRest(egg.rests)
  }
  if (egg.speechT > 0) egg.speechT = Math.max(0, egg.speechT - dt)
}

/** 有彩蛋正在進行（要一直重畫）。 */
function eggAnimating() {
  return egg.dizzy > 0 || egg.rollT > 0 || !!egg.claw || egg.clawGone > 0 || egg.faintK > 0 || egg.envelopes.length > 0
}

/** 頭暈時身體左右歪（弧度），最後一小段慢慢停下來。 */
function dizzySway(now) {
  if (egg.dizzy <= 0) return 0
  return Math.sin(now * 0.008) * 0.14 * Math.min(1, egg.dizzy / 0.8)
}

/** 繞著身體中心歪一下；原點是腳底，跟畫吉祥物時一樣。 */
function applyDizzySway(c, now) {
  const sway = dizzySway(now)
  if (!sway) return
  // 造型包有頭暈的圖、而且正在播（站在地上）：圖自己會晃，程式不再歪一次（跟累倒一樣），頭上的星星照畫
  const d = mascotDef()
  if (d.pack && d.anims && d.anims.dizzy && skinGrounded({ move: d.engine === 'fly' ? 'fly' : d.engine === 'swim' ? 'swim' : 'walk' }, crawlPose())) return
  c.translate(0, -topH() * 0.5)
  c.rotate(sway)
  c.translate(0, topH() * 0.5)
}

/** 頭暈時頭上繞圈圈的星星；原點是腳底。 */
function drawDizzyStars(c, now) {
  if (egg.dizzy <= 0) return
  const s = config.scale
  const fade = Math.min(1, egg.dizzy / 0.8)
  const cy = -topH() - 8 * s
  for (let i = 0; i < 3; i++) {
    const a = now * 0.006 + (i * Math.PI * 2) / 3
    const front = Math.sin(a) > 0 // 轉到前面的星星大一點、亮一點
    const x = Math.cos(a) * 17 * s
    const y = cy + Math.sin(a) * 5 * s
    const r = (front ? 4.2 : 3.2) * s
    c.save()
    c.globalAlpha = fade * (front ? 1 : 0.6)
    c.translate(x, y)
    c.rotate(a * 0.5)
    c.beginPath()
    for (let k = 0; k < 10; k++) {
      const rr = k % 2 ? r * 0.45 : r
      const t = (k * Math.PI) / 5 - Math.PI / 2
      if (k === 0) c.moveTo(Math.cos(t) * rr, Math.sin(t) * rr)
      else c.lineTo(Math.cos(t) * rr, Math.sin(t) * rr)
    }
    c.closePath()
    c.fillStyle = '#ffd84a'
    c.fill()
    c.lineWidth = 0.9 * s
    c.strokeStyle = '#b98510'
    c.stroke()
    c.restore()
  }
}

/** 甩掉的那隻螯（飛出去、掉在地上，最後一秒淡掉）。 */
function drawLooseClaw() {
  const c = egg.claw
  if (!c || !window.CrabArt.drawLooseClaw) return
  const load = clamp(metrics.load || 0, 0, 100)
  ctx.save()
  ctx.globalAlpha = c.landed ? Math.min(1, c.life) : 1
  ctx.translate(c.x, c.y)
  window.CrabArt.drawLooseClaw(ctx, { scale: config.scale, hue: loadToHue(load), side: c.side, angle: c.angle })
  ctx.restore()
}

/** 提醒休息的對話框：數值標籤有顯示時放在它上面，沒顯示時放在標籤的位置，跟著吉祥物走。 */
function updateSpeech() {
  const show = egg.speechT > 0
  if (speechState.visible !== show) {
    speechState.visible = show
    speech.classList.toggle('visible', show)
  }
  if (!show) return
  if (speechState.text !== egg.speechText) {
    speechState.text = egg.speechText
    speech.textContent = egg.speechText
    speechState.width = speech.offsetWidth || 160
  }
  const a = labelAnchor()
  const w = speechState.width
  const lx = Math.max(cur.left + 6, Math.min(cur.right - w - 6, a.x - w / 2))
  const y = labelState.visible ? Math.max(2, a.y - 34) : a.y
  const transform = `translate(${Math.round(lx)}px, ${Math.round(y)}px)`
  if (speechState.transform !== transform) {
    speechState.transform = transform
    speech.style.transform = transform
  }
}

// ---------------------------------------------------------------- 彩蛋：黑熊吃鮭魚

/**
 * 正在用櫻花鉤吻鮭的時候換成台灣黑熊（主程序同時記下 salmonEgg）：
 *   'enter'  鮭魚還在工具列的淺水裡游，黑熊從比較近的那一側衝進來，停在水邊
 *   'notice' 鮭魚嚇一跳
 *   'lay'    鮭魚生下一顆魚卵，沉到水底
 *   'leap'   鮭魚跳出水面想逃，被黑熊接住
 *   'eat'    黑熊坐下來抱著鮭魚啃，吃完就照常活動
 * 魚卵留在原地的一小灘水裡（roe），主程序的 salmonEgg 到時間清掉時孵化，鮭魚才能再選。
 * 位置都用螢幕座標記（sx），換角色時視窗的位置和大小可能會變。劇情進行中不能拖曳。
 */
const FEAST_STOP = 180     // 黑熊停在離鮭魚多遠（px，乘上 scale）：淺水旁邊
const FEAST_RUN = 380      // 黑熊衝過來的速度（px/s，乘上 scale）
const FEAST_NOTICE_T = 0.6
const FEAST_LAY_T = 1.0
const FEAST_LEAP_T = 0.75  // 鮭魚從水裡飛到黑熊手上要多久
const FEAST_EAT_T = 4.5    // 黑熊抱著鮭魚啃多久
const FEAST_FISH_DEPTH = 20 // 鮭魚那片淺水的深度（跟 MASCOT_DEFS.salmon 的 waterDepth 一樣）
const ROE_POOL = 84        // 魚卵那一小灘水多寬（px，乘上 scale）
const ROE_POOL_DEPTH = 11
const ROE_SIZE = 1.4       // 魚卵畫大一點，不然在工具列上不容易注意到
const ROE_DROP = 0.6       // 魚卵沉到水底要多久
const HATCH_TIME = 3.4     // 孵化的動畫多久（前一半裂開，後一半小魚苗游出來、水退掉）

let feast = null // 劇情進行中：{ phase, t, side, target, poolSX（淺水）, fishSX, fishLift, fishVX, fishVY, fishTilt, fishPhase, fishDir, water }
let roe = null   // 留在工具列上的魚卵：{ sx, drop（還在往下沉的剩餘時間）, hatchT（孵化動畫進行到幾秒，0 是還沒開始）}

const toWX = (sx) => sx - winOrigin.x

function startFeast(fishSX) {
  const s = config.scale
  const fishX = toWX(fishSX)
  // 黑熊從比較近的那一側衝進來；那一側水邊站不下的話換另一側
  let side = fishX < (cur.left + cur.right) / 2 ? -1 : 1
  const m = halfW() + 6
  const stopAt = (sd) => fishX + sd * FEAST_STOP * s
  if (stopAt(side) < cur.left + m || stopAt(side) > cur.right - m) side = -side
  actor.x = side < 0 ? cur.left - halfW() : cur.right + halfW()
  actor.lift = 0
  actor.vy = actor.vx = actor.spin = actor.tumble = 0
  actor.dir = -side
  actor.curl = 0
  crawl.mode = 'walk'
  crawl.nx = 0
  crawl.ny = -1
  crawl.angle = 0
  feast = {
    phase: 'enter', t: 0, side, target: clamp(stopAt(side), cur.left + m, cur.right - m),
    poolSX: fishSX, fishSX, fishLift: 0, fishVX: 0, fishVY: 0, fishTilt: 0, fishPhase: 0, fishDir: side, water: 1,
  }
  poseOverride = 'run'
}

let poseOverride = null // 劇情進行中爬行類（黑熊、螃蟹）的姿勢

function stepFeast(dt) {
  const f = feast
  const s = config.scale
  f.t += dt
  f.fishPhase += dt * (f.phase === 'leap' ? 14 : f.phase === 'notice' ? 9 : 4)
  stepParticles(dt)
  const fishX = toWX(f.fishSX)

  if (f.phase === 'enter') {
    // 黑熊四腳衝過來
    actor.speed = FEAST_RUN * s
    const dx = f.target - actor.x
    const step = Math.min(Math.abs(dx), actor.speed * dt)
    actor.x += Math.sign(dx) * step
    actor.dir = Math.sign(dx) || actor.dir
    actor.phase += (step / (strideOf() * s)) * Math.PI * 2
    if (Math.abs(f.target - actor.x) < 0.5) {
      actor.x = f.target
      actor.dir = f.side < 0 ? 1 : -1 // 面向鮭魚
      actor.speed = 0
      f.phase = 'notice'
      f.t = 0
      poseOverride = 'walk'
      splash(fishX, groundY() - FEAST_FISH_DEPTH * s, 8, 0.8)
    }
  } else if (f.phase === 'notice') {
    if (f.t >= FEAST_NOTICE_T) {
      f.phase = 'lay'
      f.t = 0
      // 生下一顆魚卵，慢慢沉到水底
      roe = { sx: f.fishSX, drop: ROE_DROP, hatchT: 0 }
      window.crabAPI.salmonEggAt(f.fishSX)
    }
  } else if (f.phase === 'lay') {
    if (f.t >= FEAST_LAY_T) {
      // 跳出水面想逃：照拋物線飛到黑熊手上（重力跟平常跳出水面一樣）
      f.phase = 'leap'
      f.t = 0
      const g = LEAP_GRAVITY * s
      const tx = actor.x + actor.dir * 6 * s
      const rise = 42 * s // 黑熊坐下來抱著的高度
      f.fishVX = (tx - fishX) / FEAST_LEAP_T
      f.fishVY = -(rise + 0.5 * g * FEAST_LEAP_T * FEAST_LEAP_T) / FEAST_LEAP_T
      f.fishDir = f.fishVX >= 0 ? 1 : -1
      splash(fishX, groundY() - FEAST_FISH_DEPTH * s, 12, 1)
    }
  } else if (f.phase === 'leap') {
    const g = LEAP_GRAVITY * s
    f.fishVY += g * dt
    f.fishSX += f.fishVX * dt
    f.fishLift -= f.fishVY * dt
    f.fishTilt = clamp(Math.atan2(f.fishVY, Math.abs(f.fishVX)), -1.2, 1.2)
    f.water = Math.max(0, f.water - dt * 1.2)
    if (f.t >= FEAST_LEAP_T) {
      // 接住了：坐下來抱著啃
      f.phase = 'eat'
      f.t = 0
      poseOverride = 'eat'
    }
  } else if (f.phase === 'eat') {
    f.water = Math.max(0, f.water - dt * 1.2)
    if (f.t >= FEAST_EAT_T) endFeast()
  }
  updateBlink(dt)
}

/** 劇情結束（或中途換了角色）：魚卵還沒生的話直接放在鮭魚那裡，黑熊照常活動。 */
function endFeast() {
  if (!feast) return
  if (!roe) {
    roe = { sx: feast.fishSX, drop: 0, hatchT: 0 }
    window.crabAPI.salmonEggAt(feast.fishSX)
  }
  feast = null
  poseOverride = null
  actor.speed = 0
  actor.pause = 1
  if (crawlFree()) crawlFall(0, 0) // 整個畫面模式：從工具列上接回原本的爬行
}

/** 主程序的 salmonEgg 跟畫面上的魚卵對齊：有魚卵但還沒畫（剛開程式）就放上去；魚卵被清掉了就開始孵化。 */
function syncRoe() {
  const egg = config.salmonEgg
  if (egg && !roe && !feast) {
    const sx = Number.isFinite(egg.x) ? egg.x : winOrigin.x + (cur.left + cur.right) / 2
    roe = { sx, drop: 0, hatchT: 0 }
  } else if (!egg && roe && !roe.hatchT) {
    roe.hatchT = 0.001
  }
}

function stepRoe(dt) {
  if (!roe) return
  if (roe.drop > 0) roe.drop = Math.max(0, roe.drop - dt)
  if (!roe.hatchT) return
  const before = roe.hatchT
  roe.hatchT += dt
  if (before < HATCH_TIME / 2 && roe.hatchT >= HATCH_TIME / 2) {
    // 裂開了，小魚苗游出來
    const s = config.scale
    splash(toWX(roe.sx), groundY() - ROE_POOL_DEPTH * s, 5, 0.5)
    egg.speechText = '櫻花鉤吻鮭孵化了！又可以選牠了'
    egg.speechT = SPEECH_TIME
  }
  if (roe.hatchT >= HATCH_TIME) roe = null
}

/** 魚卵和那一小灘水；孵化時魚卵裂開、小魚苗游出來，水慢慢退掉。 */
function drawRoe(now) {
  if (!roe) return
  const s = config.scale
  const x = toWX(roe.sx)
  const half = HATCH_TIME / 2
  const fade = roe.hatchT > half ? Math.max(0, 1 - (roe.hatchT - half) / half) : 1
  const water = {
    x, width: ROE_POOL * s, surfaceY: groundY() - ROE_POOL_DEPTH * s, groundY: groundY(),
    amount: fade, time: roe.hatchT ? now : 0, scale: s, // 平常水是靜止的，不用一直重畫
  }
  ART.turtle.drawWaterBack(ctx, water)
  if (roe.hatchT < half || !roe.hatchT) {
    ctx.save()
    ctx.translate(x, groundY() - 1 * s - (roe.drop / ROE_DROP) * 12 * s) // 從鮭魚肚子的高度沉下去
    ART.salmon.drawEgg(ctx, { scale: s * ROE_SIZE, time: now, crack: roe.hatchT ? roe.hatchT / half : 0 })
    ctx.restore()
  } else {
    // 小魚苗從卵裡游出來，往上浮一點、扭來扭去，跟著水一起淡掉
    const u = (roe.hatchT - half) / half
    ctx.save()
    ctx.globalAlpha = fade
    ctx.translate(x + Math.sin(u * 9) * 6 * s, groundY() - 2 * s - u * 4 * s)
    ART.salmon.draw(ctx, { scale: 0.32 * s, pose: 'swim', phase: now * 0.02, dir: Math.sin(u * 4) >= 0 ? 1 : -1 })
    ctx.restore()
  }
  ART.turtle.drawWaterFront(ctx, water)
}

/** 劇情裡的鮭魚和牠的淺水（黑熊另外照平常的方式畫，疊在最上面）。 */
function drawFeast(now) {
  const f = feast
  if (!f) return
  const s = config.scale
  const water = {
    x: toWX(f.poolSX),
    width: WATER_WIDTH * s, surfaceY: groundY() - FEAST_FISH_DEPTH * s, groundY: groundY(),
    amount: f.water, time: now, scale: s,
  }
  ART.turtle.drawWaterBack(ctx, water)
  if (f.phase !== 'eat') {
    ctx.save()
    ctx.translate(toWX(f.fishSX), groundY() - f.fishLift)
    ART.salmon.draw(ctx, {
      scale: s, dir: f.fishDir, phase: f.fishPhase, pose: f.phase === 'leap' ? 'leap' : 'swim',
      tilt: f.fishTilt, flinch: f.phase === 'notice' || f.phase === 'lay' ? 1 : 0, blink: 0, time: now,
    })
    ctx.restore()
  }
  ART.turtle.drawWaterFront(ctx, water)
  ART.turtle.drawParticles(ctx, turtle.particles, s)
}

// ---------------------------------------------------------------- 彩蛋：動物之間的互動

/**
 * 換角色的時候，換走的那隻（客人）還在畫面上，跟換上來的那隻演一小段：
 *   'scoop'   黑面琵鷺 → 螃蟹：螃蟹躲在工具列底下，琵鷺站在工具列上低頭用湯匙嘴掃，把螃蟹從工具列後面夾上來，
 *             往上飛；螃蟹在空中狂夾，琵鷺嚇一跳（頭上冒「！」）把牠丟下來、自己飛走，螃蟹摔得頭暈
 *   'friends' 綠蠵龜 → 台灣白海豚：白海豚游過來，兩隻並排游一段（白海豚噴兩次水），
 *             之後綠蠵龜往另一邊游走，白海豚說掰掰
 * 客人的位置用螢幕座標記（gsx）。scene.hold 是 true 的時候吉祥物照劇本走、不能拖曳；
 * 琵鷺丟下螃蟹、綠蠵龜游走的時候放手讓吉祥物照常活動，客人自己離開畫面就結束。
 */
const SCOOP_REACH = 54       // 琵鷺夾著螃蟹的螯，兩隻的中心差多遠（螃蟹比琵鷺大，吊在正下方會把琵鷺擋住）
const SCOOP_LOOK_T = 1.0     // 琵鷺低頭往工具列邊緣掃多久
const SCOOP_PULL_T = 0.9     // 把螃蟹從工具列後面夾上來要多久
const SCOOP_LIFT_T = 1.4     // 夾著螃蟹往上飛多久
const SCOOP_PINCH_T = 0.8    // 螃蟹狂夾多久琵鷺才放開
const SCOOP_LEAVE = 340      // 琵鷺嚇跑飛走的速度
const FRIENDS_SWIM = 240     // 白海豚游過來的速度
const FRIENDS_GAP = 150      // 兩隻並排游的距離
const FRIENDS_TOGETHER_T = 5 // 一起游多久
const FRIENDS_POOL = 190     // 綠蠵龜那片淺水比較窄，兩片水才不會疊太多

let scene = null

/** 換上來的那隻從比較近的那一側進場，停在客人旁邊 gap 的地方；那一側站不下就換另一側。 */
function sceneEntry(gx, gap) {
  const s = config.scale
  const m = halfW() + 6
  let side = gx < (cur.left + cur.right) / 2 ? -1 : 1
  const stop = (sd) => gx + sd * gap * s
  if (stop(side) < cur.left + m || stop(side) > cur.right - m) side = -side
  actor.x = side < 0 ? cur.left - halfW() : cur.right + halfW()
  actor.lift = 0
  actor.vy = actor.vx = actor.spin = actor.tumble = 0
  actor.dir = -side
  return { side, target: clamp(stop(side), cur.left + m, cur.right - m) }
}

function startScoop(guestSX) {
  // 琵鷺還站在原地（工具列上）；螃蟹躲在牠旁邊（畫面比較寬的那一側）的工具列底下
  const s = config.scale
  const gx = toWX(guestSX)
  const m = halfW() + 6
  let side = gx < (cur.left + cur.right) / 2 ? 1 : -1
  if (gx + side * SCOOP_REACH * s > cur.right - m || gx + side * SCOOP_REACH * s < cur.left + m) side = -side
  actor.x = gx + side * SCOOP_REACH * s
  actor.lift = -(topH() + 8 * s) // 整隻在工具列上緣底下（畫的時候會裁掉）
  actor.vy = actor.vx = actor.spin = actor.tumble = 0
  actor.dir = -side
  actor.speed = 0
  crawl.mode = 'walk'
  crawl.nx = 0
  crawl.ny = -1
  crawl.angle = 0
  scene = {
    type: 'scoop', hold: true, phase: 'look', t: 0, side,
    gsx: guestSX, glift: 0, gflap: 0, gpeck: 0, gspread: 0,
  }
}

/** 螃蟹還有一部分在工具列底下（被琵鷺從工具列後面夾上來的時候），畫的時候要裁掉工具列上緣以下。 */
function mascotUnderTaskbar() {
  return !!scene && scene.type === 'scoop' && actor.lift < 0
}

function startFriends(guestSX) {
  const { side, target } = sceneEntry(toWX(guestSX), FRIENDS_GAP)
  turtle.mode = 'water'
  turtle.water = 1
  turtle.waterX = actor.x
  turtle.tilt = 0
  scene = {
    type: 'friends', hold: true, phase: 'enter', t: 0, side, target,
    gsx: guestSX, gdir: side, gphase: 0, gwater: 1, tdir: 1, spouts: 0,
  }
}

/** 中途換了角色：客人直接消失，吉祥物照常活動。 */
function endScene() {
  scene = null
  poseOverride = null
}

function stepScene(dt) {
  if (scene.type === 'scoop') stepScoop(dt)
  else stepFriends(dt)
}

/** 走（或游）到 target，回傳到了沒。 */
function moveTo(target, speed, dt) {
  const dx = target - actor.x
  const step = Math.min(Math.abs(dx), speed * dt)
  actor.x += Math.sign(dx) * step
  if (dx) actor.dir = Math.sign(dx)
  actor.speed = speed
  return { arrived: Math.abs(target - actor.x) < 0.5, step }
}

function stepScoop(dt) {
  const c = scene
  const s = config.scale
  c.t += dt
  const gx = toWX(c.gsx)
  const flying = c.phase === 'lift' || c.phase === 'pinch' || c.phase === 'leave'
  c.gflap += dt * Math.PI * 2 * (c.phase === 'pinch' ? 9 : flying ? 4.5 : 0)
  // 換角色時視窗的位置可能剛換過：螃蟹一直對齊在琵鷺旁邊（琵鷺用螢幕座標記，不會跟著跑掉）
  if (c.phase !== 'leave') actor.x = gx + c.side * SCOOP_REACH * s
  if (c.phase === 'look') {
    // 低頭用湯匙嘴往工具列邊緣左右掃（畫法裡 peck 大的時候會自己掃）
    c.gpeck = approach(c.gpeck, 1, dt * 2.5)
    if (c.t >= SCOOP_LOOK_T) {
      c.phase = 'pull'
      c.t = 0
    }
  } else if (c.phase === 'pull') {
    // 把螃蟹從工具列後面夾上來：螯和眼睛先冒出來，腳亂踢
    const u = Math.min(1, c.t / SCOOP_PULL_T)
    actor.lift = -(topH() + 8 * s) * (1 - u * (2 - u)) // 先快後慢
    actor.phase += dt * 20
    actor.speed = 200 * s
    c.gpeck = approach(c.gpeck, 0.6, dt * 1.5)
    if (c.t >= SCOOP_PULL_T) {
      actor.lift = 0
      c.phase = 'lift'
      c.t = 0
    }
  } else if (c.phase === 'lift' || c.phase === 'pinch') {
    // 夾著螃蟹往上飛（只在工具列上時視窗只有底下一條，cur.top 是整台螢幕的頂端，高度要用視窗的頂端算）
    const top = Math.min(150 * s, groundY() - Math.max(cur.top, 0) - topH() - 120 * s)
    c.glift = approach(c.glift, Math.max(40 * s, top), dt * 140 * s)
    c.gspread = approach(c.gspread, 1, dt * 4)
    actor.x = gx + c.side * SCOOP_REACH * s
    actor.lift = Math.max(0, c.glift - 24 * s)
    const swing = c.side * 0.3 + Math.sin(c.t * 7) * (c.phase === 'pinch' ? 0.25 : 0.12)
    actor.tumble = swing
    crawl.angle = swing // 整個畫面模式是用 crawl.angle 轉
    actor.phase += dt * (c.phase === 'pinch' ? 30 : 16)
    actor.speed = 200 * s
    if (c.phase === 'lift' && c.t >= SCOOP_LIFT_T) {
      c.phase = 'pinch' // 螃蟹狂夾
      c.t = 0
    } else if (c.phase === 'pinch' && c.t >= SCOOP_PINCH_T) {
      // 琵鷺嚇一跳把螃蟹丟下來：螃蟹照平常的物理掉下去、摔得頭暈，琵鷺往另一邊飛走
      c.phase = 'leave'
      c.t = 0
      c.hold = false
      actor.vy = 0
      actor.vx = 0
      actor.speed = 0
      if (crawlFree()) {
        crawl.mode = 'held'
        crawlFall(0, 0)
      }
      startDizzy(3.5)
    }
  } else if (c.phase === 'leave') {
    c.gsx += -c.side * SCOOP_LEAVE * s * dt
    c.glift = Math.min(groundY() - Math.max(cur.top, 0) - 110 * s, c.glift + 80 * s * dt)
    c.gpeck = approach(c.gpeck, 0, dt * 2)
    if (gx < cur.left - 120 * s || gx > cur.right + 120 * s) endScene()
  }
}

function stepFriends(dt) {
  const c = scene
  const s = config.scale
  c.t += dt
  c.gphase += dt * 5
  bird.time += dt
  stepParticles(dt)
  if (c.hold) {
    // 白海豚照劇本游，淺水跟著牠
    turtle.mode = 'water'
    turtle.water = approach(turtle.water, 1, dt * 1.6)
    turtle.waterX = actor.x
    actor.phase += dt * 5
  }
  const gx = toWX(c.gsx)
  const m = halfW() + 6
  if (c.phase === 'enter') {
    if (moveTo(c.target, FRIENDS_SWIM * s, dt).arrived) {
      // 到了：往畫面比較寬的那一邊一起游
      c.phase = 'together'
      c.t = 0
      c.tdir = gx < (cur.left + cur.right) / 2 ? 1 : -1
    }
  } else if (c.phase === 'together') {
    const v = 90 * s * c.tdir * dt
    actor.x += v
    c.gsx += v
    actor.dir = c.gdir = c.tdir
    actor.speed = 90 * s
    if (Math.min(actor.x, gx) < cur.left + m || Math.max(actor.x, gx) > cur.right - m) c.tdir = -c.tdir
    // 白海豚開心地噴兩次水
    const spout = mascotDef().spout
    if (spout && c.spouts < 2 && c.t > 1.5 + c.spouts * 2) {
      c.spouts++
      const bx = actor.x + actor.dir * spout.x * s
      const by = feetY() + spout.y * s
      for (let i = 0; i < 9; i++) addParticle({ kind: 'drop', x: bx, y: by, vx: rand(-40, 40) * s, vy: -rand(180, 280) * s, r: rand(1.2, 2.2) * s, life: 1 })
    }
    if (c.t >= FRIENDS_TOGETHER_T) {
      // 綠蠵龜往比較近的那一邊游走，白海豚說掰掰之後照常活動
      c.phase = 'bye'
      c.t = 0
      c.hold = false
      c.gdir = gx < (cur.left + cur.right) / 2 ? -1 : 1
      actor.dir = -c.gdir
      actor.speed = 0
      turtle.timer = rand(6, 12)
      egg.speechText = '掰掰，綠蠵龜！'
      egg.speechT = SPEECH_TIME
    }
  } else if (c.phase === 'bye') {
    c.gsx += c.gdir * 150 * s * dt
    if (gx < cur.left - FRIENDS_POOL * s || gx > cur.right + FRIENDS_POOL * s) endScene()
  }
}

/** 客人（換走的那隻）：琵鷺畫在螃蟹後面，螃蟹才像被叼在嘴前；綠蠵龜帶著自己那一小片淺水。 */
function drawScene(now) {
  const c = scene
  if (!c) return
  const s = config.scale
  const gx = toWX(c.gsx)
  if (c.type === 'scoop') {
    ctx.save()
    ctx.translate(gx, groundY() - c.glift)
    ART.spoonbill.draw(ctx, {
      scale: s, dir: c.phase === 'leave' ? -c.side : c.side, flap: c.gflap, spread: c.gspread, peck: c.gpeck,
      look: c.phase === 'leave' ? -c.side * 0.8 : c.side * 0.8, // 轉頭看著螃蟹，夾著的時候嘴往螃蟹那邊歪
      legs: c.glift > 2 ? 'tuck' : 'stand', shadow: c.glift <= 2, blink: 0, time: now, hat: holiday(),
    })
    if (c.phase === 'pinch') {
      // 嚇一跳：頭上冒一個「！」
      ctx.translate(0, -104 * s)
      ctx.beginPath()
      ctx.arc(0, 0, 9 * s, 0, Math.PI * 2)
      ctx.fillStyle = '#ffd84a'
      ctx.fill()
      ctx.lineWidth = 1.2 * s
      ctx.strokeStyle = '#b98510'
      ctx.stroke()
      ctx.fillStyle = '#5a3a00'
      ctx.font = `bold ${Math.round(13 * s)}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('！', 0, 1 * s)
    }
    ctx.restore()
  } else {
    const water = {
      x: gx, width: FRIENDS_POOL * s, surfaceY: groundY() - WATER_DEPTH * s, groundY: groundY(),
      amount: c.gwater, time: now, scale: s,
    }
    ART.turtle.drawWaterBack(ctx, water)
    ctx.save()
    ctx.translate(gx, groundY())
    ART.turtle.draw(ctx, { scale: s, dir: c.gdir, phase: c.gphase, pose: 'swim', blink: 0, shadow: false, time: now, hat: holiday() })
    ctx.restore()
    ART.turtle.drawWaterFront(ctx, water)
  }
}
