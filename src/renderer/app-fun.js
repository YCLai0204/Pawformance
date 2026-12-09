'use strict'

/*
 * 桌面上的吉祥物（index.html）：小動作：打字時拍鍵盤、太久沒動作就去睡覺、冒險模式的桌面提示、跟滑鼠玩
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 打字時拍鍵盤

/**
 * 使用者一直打字的時候，吉祥物也變出一個小鍵盤（keyboard.js）跟著亂拍：每按一下就拍一下、亮一顆鍵、噴出一個字。
 * 按了幾下是主程序的 key-watcher.js 讀的，只有次數，不知道按了哪些鍵。
 * 要連續打一小段時間才拿出鍵盤，只打幾個字不算；打遊戲多半一直按 WASD 那幾個鍵，所以還要按過夠多種不同的鍵。
 * 開始之後只要繼續按就一直拍。
 *
 * 每種吉祥物在 MASCOT_DEFS 的 typing 決定怎麼拍：
 *   'hands'  鍵盤擋在身體前面，用手拍（螃蟹的螯、黑熊坐著把鍵盤放腿上）；畫法要支援 bash 和 prop
 *   'stomp'  站到鍵盤上踩（小鳥、琵鷺）；游泳類是趴在鍵盤上亂拍，在水裡時鍵盤浮在水面上
 *   'front'  鍵盤放在面前（穿山甲伸舌頭舔）
 * 在牆上、天花板上、飛在空中、在畫面上游的時候，會先下來（放手掉下來、找地方降落、游回工具列）才開始拍。
 */
const KB = window.KeyboardArt
const TYPE_WINDOW_MS = 2500 // 看最近多久的按鍵
const TYPE_GAP = 2          // 中間停超過幾秒，連續打字就重新算
const TYPE_START_SEC = 5    // 要連續打幾秒才拿出鍵盤（只打幾個字不會觸發）
const TYPE_START = 25       // 而且這段連續打字至少按了幾下
const TYPE_DISTINCT = 5     // 最近至少按過幾種不同的鍵（打遊戲一直按那幾個鍵就不算）
const TYPE_STOP = 2.5       // 停下來多久收起鍵盤（秒）
const TYPE_MAX_HITS = 12    // 每秒最多拍幾下（打太快也不會拍到看不清楚）
const TYPE_COOLDOWN = 8     // 拍到一半被戳、被抓走之後，多久內不會再拿出鍵盤（秒）
const TYPE_GLYPHS = 'ASDFJKLQWERUIOP;!?#@&%$*'
const TYPE_SOUNDS = ['噠', '啪', '咚', '叩']

const typing = {
  presses: [],   // 最近收到的按鍵 { t, n: 按了幾下, d: 最近按過幾種不同的鍵 }
  idle: 99,      // 多久沒按鍵了（秒）
  streak: 0,     // 已經連續打了幾秒（中間停超過 TYPE_GAP 就歸零）
  streakKeys: 0, // 這段連續打字按了幾下
  on: false,     // 鍵盤拿出來了、正在拍
  k: 0,          // 鍵盤出現到幾成（0..1），變出來、收起來時慢慢變
  cooldown: 0,
  queue: 0,      // 還沒拍出去的按鍵
  nextHit: 0,    // 離下一下還多久
  side: 1,       // 上一下用哪隻手（-1 左、1 右）
  bash: [0, 0],  // 左右手壓下去到幾成（1 = 剛拍下去，之後慢慢舉回去）
  hop: 0,        // 站在鍵盤上的被拍一下彈一下
  jolt: 0,       // 鍵盤被拍到震一下
  lit: [],       // 亮起來的鍵 { row, frac, life }
  glyphs: [],    // 噴出來的字（視窗座標）{ x, y, vx, vy, ch, big, rot, life }
  poof: 0,       // 鍵盤變出來、收起來那團煙（1 → 0）
  fakeT: 0,      // 測試按鈕：假裝打字的剩餘時間
}

function typingDef() {
  return mascotDef().typing || { style: 'stomp', w: 90 }
}

/** 正在拍鍵盤（含鍵盤正在變出來、收起來）：停在原地不走。 */
function typingNow() {
  return typing.on || typing.k > 0.01
}

/** 主程序讀到的按鍵次數。 */
function onKeys({ count, distinct }) {
  typing.presses.push({ t: performance.now(), n: count, d: distinct })
  if (typing.presses.length > 40) typing.presses.shift()
  if (typing.idle > TYPE_GAP) {
    typing.streak = 0
    typing.streakKeys = 0
  }
  typing.streakKeys += count
  typing.idle = 0
  if (typing.on) typing.queue = Math.min(typing.queue + count, 6)
  // 有按鍵就是有人在：睡覺的醒來（主程序的閒置時間要 2 秒才報一次，這邊先歸零）
  sleep.idle = 0
  sleep.fakeT = 0
}

/** 現在能不能停下來（拍鍵盤、睡覺）：要站在平的地方（工具列、視窗頂端、水面），而且沒有在忙別的。 */
function canSettle() {
  if (drag || feast || (scene && scene.hold) || fainted() || rolling() || curled()) return false
  if (isFlyer()) return bird.mode === 'perch'
  if (isSwimmer()) return turtle.mode === 'land' || turtle.mode === 'water'
  if (crawl.eatT > 0) return false // 吃完再說
  if (crawlFree()) return crawl.mode === 'walk' && crawl.ny < -0.7
  return actor.lift <= 0 && Math.abs(actor.vx) <= 5
}

/** 想拍鍵盤、想睡覺，但不在平的地方：先下來。 */
function comeDown() {
  if (drag || feast || (scene && scene.hold) || fainted()) return
  if (isFlyer()) {
    // 飛著的：不再繞圈，直接找地方降落
    if (bird.mode === 'fly' && bird.thrownT <= 0 && !(bird.target && bird.target.perch)) {
      bird.route = 0
      bird.target = null
    }
  } else if (isSwimmer()) {
    // 在畫面上游的：游回工具列的淺水
    if (turtle.mode === 'swim' && !(turtle.target && turtle.target.kind === 'rest')) {
      turtle.timer = 0
      turtle.target = null
    }
  } else if (crawlFree() && crawl.mode === 'walk' && crawl.ny >= -0.7) {
    crawlFall(crawl.nx * 60, 0) // 在牆上、天花板上：放手掉下來
  }
}

function startTyping() {
  const def = typingDef()
  typing.on = true
  typing.poof = 1
  typing.queue = Math.min(typing.queue, 3)
  typing.nextHit = 0.35 // 等鍵盤變出來再開始拍
  actor.speed = 0
  actor.pause = 0
  if (def.style === 'front') {
    // 鍵盤放在面前：前面沒地方放的話轉過去（沿著環爬的方向也要跟著換，不然下一格又轉回來）
    const reach = (def.x + def.w / 2) * config.scale
    if ((actor.dir > 0 && actor.x + reach > cur.right) || (actor.dir < 0 && actor.x - reach < cur.left)) {
      actor.dir *= -1
      crawl.move *= -1
    }
  }
}

/** 收起鍵盤。instant 是被抓走、停的視窗不見了之類的：鍵盤直接不見，不用慢慢收。 */
function stopTyping(instant) {
  if (typing.on && !instant) typing.poof = 1
  typing.on = false
  typing.queue = 0
  if (instant) typing.k = 0
}

function stepTyping(dt) {
  if (typing.fakeT > 0) {
    typing.fakeT -= dt
    if (Math.random() < dt * 8) onKeys({ count: Math.random() < 0.3 ? 2 : 1, distinct: 10 })
  }
  const now = performance.now()
  typing.idle += dt
  if (typing.idle > TYPE_GAP) {
    typing.streak = 0
    typing.streakKeys = 0
  } else {
    typing.streak += dt
  }
  typing.cooldown = Math.max(0, typing.cooldown - dt)
  typing.presses = typing.presses.filter((p) => now - p.t < TYPE_WINDOW_MS)
  let distinct = 0
  for (const p of typing.presses) distinct = Math.max(distinct, p.d)
  // 要連續打一小段時間才拿出鍵盤，只打幾個字不算
  const started = typing.streak >= TYPE_START_SEC && typing.streakKeys >= TYPE_START &&
    distinct >= TYPE_DISTINCT && typing.idle < 1
  const want = config.typingFx !== false && typing.cooldown <= 0 &&
    (typing.on ? typing.idle < TYPE_STOP : started)
  if (want && !typing.on) {
    if (canSettle() && !sleepingNow()) startTyping() // 睡著的先醒來（被按鍵叫醒後一下子就好）
    else if (!canSettle()) comeDown()
  } else if (typing.on && !want) {
    stopTyping(false)
  } else if (typing.on && !canSettle()) {
    // 被抓走、掉下去、累倒了：鍵盤直接不見；被抓走的話一陣子內不再拿出來
    if (drag) typing.cooldown = TYPE_COOLDOWN
    stopTyping(true)
  }
  typing.k = approach(typing.k, typing.on ? 1 : 0, dt / (typing.on ? 0.35 : 0.25))
  if (typing.on && typingDef().style === 'front') {
    const side = typingSide()
    if (side !== (actor.dir >= 0 ? 1 : -1)) {
      actor.dir = side
      crawl.move *= -1 // 沿著環爬的方向也要跟著換，不然下一格又轉回來
    }
  }

  if (typing.on) {
    typing.nextHit -= dt
    if (typing.queue > 0 && typing.nextHit <= 0) {
      hitKey()
      typing.queue--
      typing.nextHit = rand(0.7, 1.3) / TYPE_MAX_HITS
    }
  }
  typing.bash[0] = Math.max(0, typing.bash[0] - dt * 4.5)
  typing.bash[1] = Math.max(0, typing.bash[1] - dt * 4.5)
  typing.hop = Math.max(0, typing.hop - dt * 7)
  typing.jolt = Math.max(0, typing.jolt - dt * 9)
  typing.poof = Math.max(0, typing.poof - dt * 2.2)
  for (let i = typing.lit.length - 1; i >= 0; i--) {
    typing.lit[i].life -= dt * 3
    if (typing.lit[i].life <= 0) typing.lit.splice(i, 1)
  }
  const s = config.scale
  for (let i = typing.glyphs.length - 1; i >= 0; i--) {
    const g = typing.glyphs[i]
    g.vy += 160 * s * dt
    g.x += g.vx * dt
    g.y += g.vy * dt
    g.life -= dt * 1.1
    if (g.life <= 0) typing.glyphs.splice(i, 1)
  }
}

/** 拍一下：大多左右手輪流，拍到的那顆鍵亮起來，噴出一個字（偶爾是「噠」「啪」這種狀聲詞）。 */
function hitKey() {
  const def = typingDef()
  const s = config.scale
  const side = Math.random() < 0.8 ? -typing.side : typing.side
  typing.side = side
  typing.bash[side < 0 ? 0 : 1] = 1
  typing.hop = 1
  typing.jolt = 1
  // 拍在哪一顆：用手拍的左手拍左半邊、右手拍右半邊；放在面前的拍靠自己那一邊；站上去的踩在腳下
  const row = Math.floor(Math.random() * KB.ROWS)
  let frac
  if (def.style === 'hands') frac = side < 0 ? rand(0.06, 0.45) : rand(0.55, 0.94)
  else if (def.style === 'front') frac = actor.dir > 0 ? rand(0.05, 0.45) : rand(0.55, 0.95)
  else frac = 0.5 + side * rand(0.05, 0.35)
  typing.lit.push({ row, frac, life: 1 })
  if (typing.lit.length > 10) typing.lit.shift()

  const o = keyboardOrigin()
  const p = KB.keyPos(def.w, row, frac)
  const big = Math.random() < 0.18
  if (typing.glyphs.length > 18) typing.glyphs.shift()
  typing.glyphs.push({
    x: o.x + p.x * s,
    y: o.y + p.y * s,
    vx: (side * rand(10, 60) + rand(-20, 20)) * s,
    vy: -rand(120, 190) * s,
    ch: big ? TYPE_SOUNDS[Math.floor(Math.random() * TYPE_SOUNDS.length)] : TYPE_GLYPHS[Math.floor(Math.random() * TYPE_GLYPHS.length)],
    big,
    rot: rand(-0.4, 0.4),
    life: 1,
  })
  if (isSwimmer() && turtle.mode === 'water' && Math.random() < 0.35) {
    splash(o.x + rand(-20, 20) * s, groundY() - waterDepth(), 3, 0.5) // 在水面上拍得水花亂噴
  }
}

/**
 * 游泳類在水裡拍鍵盤：鍵盤浮在水面上（px）。站上去的稍微泡進水裡一點；
 * 放在面前的泡深一點，泡在水裡的頭才敲得到。
 */
function typingFloat() {
  if (!isSwimmer() || turtle.mode !== 'water') return 0
  return waterDepth() - (typingDef().style === 'front' ? 6 : 3) * config.scale
}

/**
 * 放在面前的鍵盤要放在哪一邊（1 右、-1 左）：照面向的那一邊，但那一邊放不下（會超出這台螢幕）就放另一邊。
 * 只在拿出鍵盤那一下檢查不夠：打字途中可能轉身、被移到螢幕邊邊，所以每次畫都重新算。
 */
function typingSide() {
  const def = typingDef()
  const d = actor.dir >= 0 ? 1 : -1
  const reach = (def.x + def.w / 2) * config.scale
  const fits = (side) => (side > 0 ? actor.x + reach <= cur.right : actor.x - reach >= cur.left)
  return fits(d) || !fits(-d) ? d : -d
}

/** 鍵盤底部中心在哪裡（視窗座標）。 */
function keyboardOrigin() {
  const def = typingDef()
  const x = actor.x + (def.style === 'front' ? typingSide() * def.x * config.scale : 0)
  return { x, y: feetY() - typingFloat() }
}

/** 站在鍵盤上的吉祥物要往上抬多少（px）：鍵盤變出來時跟著升上去，每踩一下彈一下。 */
function typingLift() {
  if (typing.k <= 0 || typingDef().style !== 'stomp') return 0
  const s = config.scale
  return (typingFloat() + KB.STAND * s) * Math.min(1, typing.k) + Math.sin(typing.hop * Math.PI) * 3 * s
}

function easeOutBack(t) {
  const u = t - 1
  return 1 + 2.7 * u * u * u + 1.7 * u * u
}

function keyboardOpts() {
  return {
    w: typingDef().w,
    pop: typing.on ? easeOutBack(typing.k) : typing.k, // 變出來時彈一下，收起來直接縮小
    lit: typing.lit,
    jolt: typing.jolt,
    hue: loadToHue(clamp(metrics.load || 0, 0, 100)), // 亮起來的鍵跟吉祥物一樣跟著負載變色
  }
}

/** 'hands' 的鍵盤：交給畫法畫在身體和手中間（畫法那邊已經縮放過，原點是腳底中心）。 */
function typingProp() {
  if (typing.k <= 0 && typing.poof <= 0) return null
  const o = keyboardOpts()
  return (c) => {
    KB.draw(c, o)
    KB.drawPoof(c, { w: o.w, t: 1 - typing.poof })
  }
}

/**
 * 'stomp'、'front' 的鍵盤：原點是腳底，畫在吉祥物後面；站在鍵盤上的順便把吉祥物抬上去，
 * 左右腳輪流踩的時候身體跟著歪一下。'hands' 的在 typingProp。
 */
function drawTypingProp(c) {
  const def = typingDef()
  if ((typing.k <= 0 && typing.poof <= 0) || def.style === 'hands') return
  const s = config.scale
  const o = keyboardOpts()
  c.save()
  c.translate(def.style === 'front' ? typingSide() * def.x * s : 0, -typingFloat())
  c.scale(s, s)
  KB.draw(c, o)
  KB.drawPoof(c, { w: o.w, t: 1 - typing.poof })
  c.restore()
  if (def.style === 'stomp' && typing.k > 0) {
    c.translate(0, -typingLift())
    c.rotate((typing.bash[1] - typing.bash[0]) * 0.06)
  }
}

/** 拍鍵盤噴出來的字（視窗座標），畫在吉祥物前面。 */
function drawTypingGlyphs() {
  if (!typing.glyphs.length) return
  const s = config.scale
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const g of typing.glyphs) {
    ctx.save()
    ctx.globalAlpha = Math.min(1, g.life * 2.5)
    ctx.translate(g.x, g.y)
    ctx.rotate(g.rot)
    ctx.font = `bold ${Math.round((g.big ? 15 : 11) * s)}px "Segoe UI", "Microsoft JhengHei", sans-serif`
    ctx.lineWidth = 3 * s
    ctx.strokeStyle = 'rgba(20, 22, 27, 0.85)'
    ctx.strokeText(g.ch, 0, 0)
    ctx.fillStyle = g.big ? '#ffd84a' : '#f4f6fa'
    ctx.fillText(g.ch, 0, 0)
    ctx.restore()
  }
  ctx.restore()
}

// ---------------------------------------------------------------- 太久沒動作就去睡覺

/**
 * 使用者太久沒碰鍵盤滑鼠（主程序用 Electron 的 powerMonitor 每 2 秒讀一次閒置了幾秒），吉祥物就停下來睡覺：
 * 閉上眼睛、頭上飄 Zzz；有動作（按鍵、主程序讀到閒置時間歸零）、被戳、被抓走就醒來。
 * 跟拍鍵盤一樣要先下到平的地方才睡。睡著之後用閒置的格數畫，使用者不在的時候也省 GPU。
 * 每種吉祥物在 MASCOT_DEFS 的 sleep 決定睡姿：小鳥變出一張圓床躺在上面、腳朝天，穿山甲捲成球，黑熊坐著打瞌睡。
 */
const SLEEP_AFTER = 5 * 60 // 幾秒沒動作就去睡覺
const BirdBed = window.BirdArt

const sleep = {
  idle: 0,       // 使用者閒置了幾秒（主程序報的，中間自己往上加）
  on: false,     // 睡著了
  k: 0,          // 睡到幾成（0 醒著 … 1 睡熟），睡著、醒來時慢慢變；小床也跟著變出來、收起來
  poof: 0,       // 小床變出來、收起來那團煙（1 → 0）
  fakeT: 0,      // 測試按鈕：假裝閒置的剩餘時間
  napT: 0,       // 冒險模式打輸頭目：打個小盹的剩餘時間（「太久沒動作就去睡覺」關著也會睡）
}

function sleepDef() {
  return mascotDef().sleep || {}
}

/** 正在睡（含正在睡著、正在醒來）：停在原地不走。 */
function sleepingNow() {
  return sleep.on || sleep.k > 0.01
}

/** 打字或睡覺：停在原地。 */
function stayPut() {
  return typingNow() || sleepingNow() || playHolding()
}

function stepSleep(dt) {
  if (sleep.fakeT > 0) sleep.fakeT -= dt
  if (sleep.napT > 0) sleep.napT -= dt
  sleep.idle += dt
  const idleSleep = config.sleepIdle !== false && (sleep.fakeT > 0 || sleep.idle >= SLEEP_AFTER)
  const want = !typing.on && (idleSleep || sleep.napT > 0)
  if (want && !sleep.on) {
    if (canSettle()) startSleep()
    else comeDown()
  } else if (sleep.on && !want) {
    wakeUp(false)
  } else if (sleep.on && !canSettle()) {
    wakeUp(true) // 被抓走、掉下去
  }
  sleep.k = approach(sleep.k, sleep.on ? 1 : 0, dt / (sleep.on ? 0.8 : 0.4))
  sleep.poof = Math.max(0, sleep.poof - dt * 2.2)
}

function startSleep() {
  sleep.on = true
  if (sleepDef().bed) sleep.poof = 1
  actor.speed = 0
  actor.pause = 0
}

/** 醒來。instant 是被抓走、被戳、停的地方不見了：直接睜眼，小床直接不見。 */
function wakeUp(instant) {
  sleep.fakeT = 0
  sleep.napT = 0
  if (!sleep.on) return
  sleep.on = false
  if (instant) sleep.k = 0
  else if (sleepDef().bed) sleep.poof = 1
  // 剛睡醒不要馬上跟滑鼠玩：睡覺時倒數照樣在跑，使用者一回來動滑鼠就會撲上去，所以醒來重新倒數
  play.cd = Math.max(play.cd, rand(PLAY_EVERY[0], PLAY_EVERY[1]))
  // 小鳥醒來伸個懶腰
  if (!instant && isFlyer() && bird.mode === 'perch') {
    bird.act = 'stretch'
    bird.actT = 1.8
    bird.stretchSide = Math.random() < 0.5 ? -1 : 1
  }
}

/** 主程序報的閒置秒數。 */
function onIdle(seconds) {
  if (Number.isFinite(seconds)) sleep.idle = seconds
}

function bedShown() {
  return !!(sleepDef().bed && BirdBed.drawBed && (sleep.k > 0 || sleep.poof > 0))
}

/** 躺在床上時往上抬多少（px）。 */
function bedLift() {
  return bedShown() ? BirdBed.BED_LIFT * config.scale * Math.min(1, sleep.k) : 0
}

function bedPop() {
  return sleep.on ? easeOutBack(sleep.k) : sleep.k // 變出來時彈一下，收起來直接縮小
}

/**
 * 圓床的後半（底座、後半圈床緣、軟墊），原點是腳底；畫完把小鳥抬到軟墊上躺著。
 * 回傳 true 的話呼叫端畫完小鳥要 restore，再畫前半。
 */
function drawBedBack(c, now) {
  if (!bedShown()) return false
  const s = config.scale
  c.save()
  c.scale(s, s)
  BirdBed.drawBed(c, { part: 'back', pop: bedPop(), time: now })
  KB.drawPoof(c, { w: 80, t: 1 - sleep.poof })
  c.restore()
  c.save()
  // 小鳥超出床底的部分（倒下去途中的翅膀、身體）裁掉，不要穿到底座前面
  c.scale(s, s)
  BirdBed.clipBed(c, bedPop())
  c.scale(1 / s, 1 / s)
  c.translate(0, -bedLift())
  return true
}

/** 圓床的前半（前半圈胖胖的床緣），蓋在小鳥的下緣前面。 */
function drawBedFront(c, now) {
  const s = config.scale
  c.save()
  c.scale(s, s)
  BirdBed.drawBed(c, { part: 'front', pop: bedPop(), time: now })
  c.restore()
}

/** 睡覺時頭上飄的 Zzz（視窗座標）。 */
function drawZzz(now) {
  if (sleep.k < 0.3) return
  const s = config.scale
  // 從頭的右側往右上飄，才不會跟頭上的數值標籤疊在一起
  const x0 = actor.x + halfW() * 0.55
  const y0 = feetY() - topH() * 0.85 - bedLift()
  const fade = Math.min(1, (sleep.k - 0.3) / 0.4)
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (let i = 0; i < 3; i++) {
    const t = (now * 0.00035 + i / 3) % 1
    ctx.globalAlpha = Math.sin(t * Math.PI) * fade
    ctx.font = `bold ${Math.round((8 + t * 8) * s)}px "Segoe UI", sans-serif`
    const x = x0 + (t * 16 + Math.sin(t * 6 + i) * 3) * s
    const y = y0 - t * 34 * s
    ctx.lineWidth = 3 * s
    ctx.strokeStyle = 'rgba(20, 22, 27, 0.8)'
    ctx.strokeText('Z', x, y)
    ctx.fillStyle = '#e6edff'
    ctx.fillText('Z', x, y)
  }
  ctx.restore()
}

// ---------------------------------------------------------------- 冒險模式的桌面提示

/**
 * 冒險模式（遊戲在主程序跑，見 src/main/adventure.js）有事情發生時，吉祥物頭上冒一下提示：
 *   'level'   升級：「Lv.12」和幾顆小星星
 *   'loot'    挖到收藏品（寶箱）、掉裝備（寶石），顏色跟著稀有度
 *   'rebirth' 轉生：身上閃一圈光，頭上「轉生 ★2」
 *   'nap'     打輸頭目：打個小盹（跟太久沒動作去睡覺同一套，有動作、被戳就醒）
 * 一次只冒一個，排隊輪流；全螢幕遊戲、簡報的時候主程序不會送過來。
 */
const RPG_FX_TIME = { level: 2.6, loot: 2.2, rebirth: 3.2 }
const RPG_RARITY_COLOR = ['#e4e7ee', '#5aa7ff', '#b57bff', '#ffc23d']
const rpgFx = [] // 排隊中的提示：{ kind, t（已經顯示幾秒）, ... }

function onRpgFx(fx) {
  if (!fx || typeof fx !== 'object') return
  if (fx.kind === 'nap') {
    sleep.napT = Math.max(sleep.napT, Number(fx.seconds) || 60)
    return
  }
  if (!RPG_FX_TIME[fx.kind] || rpgFx.length >= 5) return
  rpgFx.push({ ...fx, t: 0 })
}

function stepRpgFx(dt) {
  if (!rpgFx.length) return
  rpgFx[0].t += dt
  if (rpgFx[0].t >= RPG_FX_TIME[rpgFx[0].kind]) rpgFx.shift()
}

/** 提示要清掉、重畫的範圍（頭上那一塊，轉生時身體周圍一大圈）。 */
function rpgFxBox() {
  if (!rpgFx.length) return null
  const s = config.scale
  const a = labelAnchor()
  if (rpgFx[0].kind === 'rebirth') {
    const cy = feetY() - topH() / 2
    return { x: actor.x - 110 * s, y: Math.min(cy - 110 * s, a.y - 70 * s), w: 220 * s, h: Math.max(220 * s, cy + 110 * s - (a.y - 70 * s)) }
  }
  return { x: a.x - 70 * s, y: a.y - 80 * s, w: 140 * s, h: 100 * s }
}

function drawRpgFx(now) {
  const fx = rpgFx[0]
  if (!fx) return
  const s = config.scale
  const dur = RPG_FX_TIME[fx.kind]
  const k = fx.t / dur
  const alpha = Math.min(1, fx.t / 0.2, (dur - fx.t) / 0.6)
  const a = labelAnchor()
  const x = a.x
  const y = a.y - 8 * s - k * 26 * s
  ctx.save()
  ctx.globalAlpha = Math.max(0, alpha)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const text = (str, ty, size, fill) => {
    ctx.font = `bold ${Math.round(size * s)}px "Segoe UI", "Microsoft JhengHei", sans-serif`
    ctx.lineWidth = 4 * s
    ctx.strokeStyle = 'rgba(20, 22, 27, 0.85)'
    ctx.strokeText(str, x, ty)
    ctx.fillStyle = fill
    ctx.fillText(str, x, ty)
  }
  if (fx.kind === 'level') {
    text(`Lv.${fx.level} ↑`, y, 15, '#ffd23d')
    for (let i = 0; i < 4; i++) {
      const ang = now / 400 + (i / 4) * Math.PI * 2
      rpgStar(x + Math.cos(ang) * 34 * s, y + Math.sin(ang) * 12 * s, (3.5 + (i % 2) * 1.5) * s, '#fff3a0')
    }
  } else if (fx.kind === 'loot') {
    const pop = easeOutBack(Math.min(1, fx.t / 0.35))
    const color = RPG_RARITY_COLOR[fx.rarity] || RPG_RARITY_COLOR[0]
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(pop * s, pop * s)
    if (fx.rarity >= 2) {
      // 史詩、傳說：後面一圈光芒
      ctx.save()
      ctx.rotate(now / 900)
      ctx.fillStyle = color
      ctx.globalAlpha *= 0.35
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4)
        ctx.beginPath()
        ctx.moveTo(-3, 0)
        ctx.lineTo(0, -24)
        ctx.lineTo(3, 0)
        ctx.fill()
      }
      ctx.restore()
    }
    if (fx.what === 'treasure') rpgChest(color)
    else rpgGem(color)
    ctx.restore()
  } else if (fx.kind === 'rebirth') {
    const cx = actor.x
    const cy = feetY() - topH() / 2
    const r = (10 + Math.min(1, fx.t / 1.6) * 90) * s
    ctx.save()
    ctx.globalAlpha = Math.max(0, alpha) * (1 - Math.min(1, fx.t / 1.6) * 0.7)
    const g = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r)
    g.addColorStop(0, 'rgba(255, 220, 120, 0)')
    g.addColorStop(0.75, 'rgba(255, 210, 90, 0.55)')
    g.addColorStop(1, 'rgba(255, 210, 90, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    text(`轉生 ${'★'.repeat(Math.min(10, fx.count || 1))}`, y, 14, '#ffd23d')
  }
  ctx.restore()
}

function rpgStar(x, y, r, color) {
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r
    const ang = (i / 10) * Math.PI * 2 - Math.PI / 2
    ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr)
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(20, 22, 27, 0.6)'
  ctx.stroke()
  ctx.restore()
}

/** 小寶箱（挖到收藏品），原點在中間，大約 30px 寬（還沒乘 scale）。 */
function rpgChest(color) {
  ctx.lineWidth = 2
  ctx.strokeStyle = '#3b2f2a'
  ctx.fillStyle = '#b8703a'
  ctx.beginPath()
  ctx.roundRect(-14, -4, 28, 16, 3)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#d08a4a'
  ctx.beginPath()
  ctx.roundRect(-14, -14, 28, 11, [6, 6, 2, 2])
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = color
  ctx.fillRect(-14, -5, 28, 3)
  ctx.beginPath()
  ctx.roundRect(-4, -7, 8, 9, 2)
  ctx.fill()
  ctx.stroke()
}

/** 小寶石（掉裝備）。 */
function rpgGem(color) {
  ctx.lineWidth = 2
  ctx.strokeStyle = '#3b2f2a'
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(-12, -6)
  ctx.lineTo(-6, -13)
  ctx.lineTo(6, -13)
  ctx.lineTo(12, -6)
  ctx.lineTo(0, 12)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)'
  ctx.beginPath()
  ctx.moveTo(-6, -6)
  ctx.lineTo(-2, -11)
  ctx.lineTo(2, -6)
  ctx.closePath()
  ctx.fill()
}

// ---------------------------------------------------------------- 跟滑鼠玩

/**
 * 使用者在看影片、寫文件、逛網頁這類休閒的時候，每隔幾分鐘跟游標玩一小段時間：
 * 盯著游標、屁股扭一扭，然後撲上去（像貓追逗貓棒）；游標一直動就一直追著撲，碰到游標「啪」一下。
 * 是不是休閒由主程序判斷（前景是瀏覽器、影片播放器、Office 這類程式，沒有全螢幕遊戲、GPU 負載不高），
 * 玩遊戲的時候不會跑出來搗亂。
 * 只是畫面上的動作：游標位置是主程序讀的，不會動到游標；玩的時候整片視窗維持穿透，
 * 點擊一律落到後面的程式，不會因為吉祥物撲到游標底下就點到牠。
 *
 *   爬的（螃蟹、黑熊、穿山甲）  站在地上或視窗頂端，太遠就先跳近一點，搆得到就撲上去，落在下面的地方
 *   飛的（小鳥、琵鷺）          飛到游標旁邊盤旋，再從游標身上俯衝過去，換邊再來
 *   游的                        整個畫面模式：游到游標旁邊，再衝刺穿過去；工具列模式：在淺水裡游到游標底下，會跳的跳起來
 */
const PLAY_EVERY = [180, 360]  // 兩次之間隔多久（秒）
const PLAY_FIRST = [60, 120]   // 開程式之後第一次最快多久
const PLAY_LENGTH = [10, 15]   // 一次玩多久（秒）
const PLAY_RETRY = 60          // 被打斷（打字、被抓走、切到遊戲）之後多久再試（秒）
const PLAY_MOVED_MS = 3000     // 游標最近這麼久內有動才開始（使用者正在用滑鼠）
const PLAY_AIM = [0.5, 1.0]    // 撲之前盯著、扭屁股多久（秒）
const PLAY_REACH = 300         // 爬的撲得到多遠（px，乘上 scale），再遠就先跳近一點
const PLAY_HOP = 150           // 跳近一點一次跳多遠
const PLAY_MAX_H = 320         // 最高跳多高
const PLAY_SIDE = 80           // 飛的、游的在游標旁邊多遠盤旋
const PLAY_HIT = 30            // 身體中心離游標這麼近就算撲到
const PLAY_PATIENCE = 2.5      // 飛的、游的盤旋這麼久還到不了旁邊，游標不太遠就直接衝（秒）
const PLAY_DASH_MAX = 350      // 直接衝的話游標最遠多遠（px，乘上 scale）

const play = {
  on: false,
  t: 0,                        // 這次還剩幾秒
  cd: rand(PLAY_FIRST[0], PLAY_FIRST[1]), // 離下一次還多久
  phase: 'aim',                // 'aim' 盯著、扭屁股 | 'go' 撲出去了（在空中、俯衝、衝刺中）
  phaseT: 0,
  aimT: 0,                     // 這次盯著多久了（飛的、游的一直到不了旁邊，太久就直接衝）
  side: 1,                     // 飛的、游的現在在游標的哪一邊
  hit: false,                  // 這一撲碰到游標了沒
  fake: 0,                     // 測試按鈕：假裝在休閒的剩餘時間
  fx: [],                      // 撲到游標時的「啪」{ x, y, life }（視窗座標）
}
let leisure = false            // 主程序說現在是休閒時間
let pointer = null             // 主程序讀到的游標位置（螢幕座標）{ x, y, t: 最後一次移動的時間, vx, vy: 移動速度（px/s）}

/** 游標在視窗座標的位置；不在吉祥物這台螢幕上就是 null。 */
function playPoint() {
  if (!pointer) return null
  const x = pointer.x - winOrigin.x
  const y = pointer.y - winOrigin.y
  if (x < cur.left || x > cur.right || y < cur.top || y > cur.bottom) return null
  return { x, y }
}

/** 身體中心（撲到游標要用身體碰到，不是腳）。 */
function playBody() {
  if (crawlFree()) return crawlCenter()
  return { x: actor.x, y: feetY() - topH() * 0.5 }
}

/** 現在可以玩嗎：休閒時間、而且沒在忙別的。 */
function playAllowed() {
  if (config.mousePlay === false || !(leisure || play.fake > 0)) return false
  if (drag || feast || scene || fainted() || rolling() || curled() || egg.dizzy > 0) return false
  return !typingNow() && !sleepingNow()
}

/** 這隻現在的狀態能不能開始（站穩了、不是被丟出去飛到一半）。 */
function playReady() {
  if (isFlyer()) return bird.thrownT <= 0
  if (isSwimmer()) return swimFree() ? ['swim', 'water', 'land'].includes(turtle.mode) : turtle.mode === 'water'
  return canSettle()
}

/** 爬的玩的時候停在原地，不自己走開（跳起來、落地交給原本的物理）。 */
function playHolding() {
  return play.on && !isFlyer() && !isSwimmer()
}

function startPlay() {
  const p = playPoint()
  const s = config.scale
  play.on = true
  play.t = play.fake > 0 ? Math.max(play.fake, 8) : rand(PLAY_LENGTH[0], PLAY_LENGTH[1])
  play.phase = 'aim'
  play.phaseT = rand(PLAY_AIM[0], PLAY_AIM[1])
  play.hit = false
  play.side = actor.x < p.x ? -1 : 1
  setHover(false) // 玩的時候不接管滑鼠
  if (isFlyer() && bird.mode === 'perch') takeOff(actor.x + play.side) // 往游標那邊飛起來
  if (swimFree() && (turtle.mode === 'water' || turtle.mode === 'land')) {
    // 游出淺水，往游標那邊游上去
    turtle.mode = 'swim'
    turtle.timer = rand(14, 30)
    turtle.vx = -play.side * Math.max(actor.speed, 80 * s)
    turtle.vy = -rand(60, 120) * s
    turtle.target = null
    splash(actor.x, groundY() - waterDepth(), 10)
  }
}

/** 玩夠了、或被打斷（cd 比較短）：回去做原本的事。 */
function endPlay(cd = rand(PLAY_EVERY[0], PLAY_EVERY[1])) {
  play.on = false
  play.cd = cd
  play.fake = 0
  if (isFlyer() && bird.target && bird.target.play) {
    bird.target = null
    bird.route = 0 // 直接找地方降落
  }
  if (isSwimmer() && turtle.target && turtle.target.play) turtle.target = null
}

function stepPlay(dt) {
  if (play.fake > 0) play.fake -= dt
  for (const f of play.fx) f.life -= dt * 2.2
  play.fx = play.fx.filter((f) => f.life > 0)
  const p = playPoint()
  if (!play.on) {
    play.cd -= dt
    const moved = pointer && performance.now() - pointer.t < PLAY_MOVED_MS
    if ((play.cd <= 0 || play.fake > 0) && p && moved && playAllowed() && playReady()) startPlay()
    return
  }
  play.t -= dt
  if (!playAllowed() || !p) {
    endPlay(PLAY_RETRY)
    return
  }
  if (play.t <= 0) {
    endPlay()
    return
  }
  play.phaseT -= dt
  play.aimT = play.phase === 'aim' ? play.aimT + dt : 0
  if (isFlyer()) stepPlayFly(p)
  else if (isSwimmer()) stepPlaySwim(p)
  else stepPlayCrawl(p)
  // 撲出去的時候身體碰到游標：「啪」一下
  if (play.phase === 'go' && !play.hit) {
    const b = playBody()
    if (Math.hypot(p.x - b.x, p.y - b.y) < PLAY_HIT * config.scale) {
      play.hit = true
      play.fx.push({ x: p.x, y: p.y, life: 1 })
    }
  }
}

/** 爬的：站穩之後盯著游標、扭屁股，時間到就撲上去（太遠就先跳近一點）。 */
function stepPlayCrawl(p) {
  if (play.phase === 'go') {
    if (canSettle()) {
      // 落地站穩了：再盯一下
      play.phase = 'aim'
      play.phaseT = rand(PLAY_AIM[0], PLAY_AIM[1]) * 0.8
    }
    return
  }
  if (!canSettle() || play.phaseT > 0) return
  pounceAt(playLead(p, pounceAt(p, true)))
  play.phase = 'go'
  play.hit = false
}

/** 往游標跳過去：游標在上面就讓最高點剛好在游標那裡，在下面就小跳一下落過去；太遠就先往那邊跳一小段。 */
function pounceAt(p, dryRun) {
  const s = config.scale
  const g = GRAVITY
  const y0 = feetY()
  let dx = p.x - actor.x
  const ty = p.y + topH() * 0.35 // 腳落在游標下面一點，撲到的是身體
  const far = Math.abs(dx) > PLAY_REACH * s
  const room = Math.max(24 * s, y0 - Math.max(cur.top, 0) - topH() - 4) // 上面還有多少空間
  let vy
  let T
  if (far) {
    dx = Math.sign(dx) * PLAY_HOP * s
    vy = -Math.sqrt(2 * g * Math.min(45 * s, room))
    T = (2 * -vy) / g // 落回同樣的高度
  } else if (ty < y0) {
    // 游標在上面：橫著跳得越遠，弧線也拉高一點，才不會平平地射出去
    const h = clamp(Math.max(y0 - ty, Math.abs(dx) * 0.3), 24 * s, Math.min(PLAY_MAX_H * s, room))
    vy = -Math.sqrt(2 * g * h)
    T = -vy / g
  } else {
    const h = Math.min(Math.max(30 * s, Math.abs(dx) * 0.2), room)
    vy = -Math.sqrt(2 * g * h)
    T = (-vy + Math.sqrt(vy * vy + 2 * g * (ty - y0))) / g
  }
  if (dryRun) return T // 只算要飛多久（瞄準游標等一下會在哪）
  const vx = dx / Math.max(0.12, T)
  actor.dir = dx >= 0 ? 1 : -1
  if (crawlFree()) {
    crawlFall(vx, vy)
    crawl.spin = 0
  } else {
    actor.vx = vx
    actor.vy = vy
    actor.spin = 0
    actor.lift = Math.max(actor.lift, 0.01)
  }
}

/** 飛的：在游標旁邊盤旋，時間到就從游標身上俯衝過去，到另一邊再來。 */
function stepPlayFly(p) {
  const s = config.scale
  const b = flightBounds()
  if (bird.mode === 'perch') takeOff(actor.x + play.side)
  const body = topH() * 0.5
  const beside = () => ({
    x: clamp(p.x + play.side * PLAY_SIDE * s, b.left, b.right),
    y: clamp(p.y + body - 30 * s, b.top, b.bottom - 10 * s),
    perch: null,
    play: true,
  })
  bird.target = beside()
  if (play.phase === 'go') {
    if (play.phaseT <= 0) {
      play.phase = 'aim'
      play.phaseT = rand(PLAY_AIM[0], PLAY_AIM[1])
    }
    return
  }
  // 還沒飛到旁邊就先不衝（盤旋太久的話，游標不太遠就直接衝）
  if (Math.hypot(bird.target.x - actor.x, bird.target.y - feetY()) > 60 * s && !playImpatient(p)) play.phaseT = Math.max(play.phaseT, 0.3)
  if (play.phaseT > 0) return
  // 俯衝：直直衝過游標（補上剛被丟出去那段的重力，才會剛好穿過游標；瞄準到的時候游標在哪）
  const aim = playLead(p, Math.hypot(p.x - actor.x, p.y + body - feetY()) / (750 * s))
  const tx = aim.x
  const ty = clamp(aim.y + body, b.top, b.bottom)
  const dx = tx - actor.x
  const dy = ty - feetY()
  const d = Math.hypot(dx, dy) || 1
  const v = 750 * s
  const T = d / v
  bird.vx = dx / T
  bird.vy = dy / T - 0.5 * GRAVITY * 0.7 * T
  bird.thrownT = T + 0.08
  play.phase = 'go'
  play.phaseT = T + 0.35
  play.hit = false
  play.side *= -1 // 衝過去之後在另一邊盤旋
  bird.target = beside()
}

/** 盤旋太久還到不了旁邊，而且游標不太遠：直接衝。 */
function playImpatient(p) {
  const b = playBody()
  return play.aimT > PLAY_PATIENCE && Math.hypot(p.x - b.x, p.y - b.y) < PLAY_DASH_MAX * config.scale
}

/** 游的：整個畫面模式游到游標旁邊再衝過去；工具列模式在淺水裡游到游標底下，會跳的跳起來撲。 */
function stepPlaySwim(p) {
  const s = config.scale
  const body = topH() * 0.5
  if (!swimFree()) {
    if (turtle.mode === 'leap') return
    if (play.phase === 'go') {
      play.phase = 'aim'
      play.phaseT = rand(PLAY_AIM[0], PLAY_AIM[1])
    }
    if (turtle.mode !== 'water') return
    turtle.timer = Math.max(turtle.timer, 2) // 玩的時候不上岸
    const dx = playLead(p, 0.4).x - actor.x
    if (Math.abs(dx) > 30 * s) {
      actor.dir = dx > 0 ? 1 : -1
      turtle.boost = Math.max(turtle.boost, 0.2) // 游快一點
      play.phaseT = Math.max(play.phaseT, 0.2)
      return
    }
    if (play.phaseT > 0) return
    // 會跳的：跳到游標的高度，最高點剛好在游標那裡
    const want = Math.max(40 * s, groundY() - waterDepth() - (p.y + body * 0.6))
    if (mascotDef().leap && startLeap(1, want)) {
      const T = -actor.vy / (LEAP_GRAVITY * s)
      turtle.vx = (playLead(p, T).x - actor.x) / Math.max(0.2, T)
      play.phase = 'go'
      play.hit = false
    } else {
      // 不會跳的（綠蠵龜）：在游標底下潑一下水
      splash(actor.x + actor.dir * 16 * s, groundY() - waterDepth(), 12, 1.2)
      play.phaseT = rand(PLAY_AIM[0], PLAY_AIM[1]) + 0.6
    }
    return
  }
  if (turtle.mode !== 'swim') return
  const top = cur.top + topH() + 10
  const beside = (extra = {}) => ({
    kind: 'play',
    play: true,
    x: clamp(p.x + play.side * PLAY_SIDE * s, cur.left + halfW() + 6, cur.right - halfW() - 6),
    y: clamp(p.y + body, top, groundY()),
    ...extra,
  })
  if (play.phase === 'go') {
    if (play.phaseT <= 0) {
      play.phase = 'aim'
      play.phaseT = rand(PLAY_AIM[0], PLAY_AIM[1])
      turtle.target = beside()
    }
    return
  }
  turtle.target = beside()
  if (Math.hypot(turtle.target.x - actor.x, turtle.target.y - feetY()) > 50 * s && !playImpatient(p)) play.phaseT = Math.max(play.phaseT, 0.3)
  if (play.phaseT > 0) return
  // 衝刺：往游標衝過去，穿到另一邊（瞄準到的時候游標在哪）
  const aim = playLead(p, Math.hypot(p.x - actor.x, p.y + body - feetY()) / (520 * s))
  const dx = aim.x - actor.x
  const dy = clamp(aim.y + body, top, groundY()) - feetY()
  const d = Math.hypot(dx, dy) || 1
  const v = 520 * s
  turtle.vx = (dx / d) * v
  turtle.vy = (dy / d) * v
  turtle.boost = 0.8
  play.phase = 'go'
  play.phaseT = d / v + 0.5
  play.hit = false
  play.side *= -1
  turtle.target = beside({ dash: true })
}

/** 爬的玩的時候臉朝游標看（站穩時整隻轉過去面對游標）。 */
function playLook(dt) {
  const p = playPoint()
  if (!p) return
  const s = config.scale
  const b = playBody()
  actor.look = approach(actor.look, clamp((p.x - b.x) / (120 * s), -1, 1), dt * 6)
  actor.lookY = approach(actor.lookY, clamp((p.y - b.y) / (120 * s), -1, 1), dt * 6)
  if (play.phase === 'aim' && canSettle()) actor.dir = p.x >= actor.x ? 1 : -1
}

/** 爬的撲之前蹲低、扭屁股（原點在腳底）。 */
function applyPlayCrouch(c, now) {
  if (!play.on || play.phase !== 'aim' || !canSettle()) return
  const k = clamp((1.1 - play.phaseT) / 0.6, 0.35, 1) // 越接近撲出去蹲得越低
  const wiggle = Math.sin(now * 0.028)
  c.rotate(wiggle * 0.05 * k)
  c.scale(1 + 0.06 * k, 1 - 0.1 * k)
}

/** 撲到游標的「啪」：一圈往外擴的圈和幾道短線（視窗座標）。 */
function drawPlayFx() {
  if (!play.fx.length) return
  const s = config.scale
  ctx.save()
  ctx.lineCap = 'round'
  for (const f of play.fx) {
    const t = 1 - f.life
    ctx.globalAlpha = Math.min(1, f.life * 1.5)
    const r = (6 + t * 18) * s
    for (const [w, color] of [[4.5 * s, 'rgba(20, 22, 27, 0.6)'], [2.2 * s, '#ffe27a']]) {
      ctx.lineWidth = w
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2)
      ctx.stroke()
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3
        ctx.beginPath()
        ctx.moveTo(f.x + Math.cos(a) * (r + 4 * s), f.y + Math.sin(a) * (r + 4 * s))
        ctx.lineTo(f.x + Math.cos(a) * (r + 10 * s), f.y + Math.sin(a) * (r + 10 * s))
        ctx.stroke()
      }
    }
  }
  ctx.restore()
}

function onPointer(pos) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return
  const now = performance.now()
  let vx = 0
  let vy = 0
  if (pointer) {
    // 游標的速度（平滑一下），撲過去的時候瞄準牠到的時候游標會在哪
    const dt = (now - pointer.t) / 1000
    if (dt > 0.02 && dt < 0.5) {
      vx = pointer.vx * 0.5 + ((pos.x - pointer.x) / dt) * 0.5
      vy = pointer.vy * 0.5 + ((pos.y - pointer.y) / dt) * 0.5
    }
  }
  pointer = { x: pos.x, y: pos.y, t: now, vx, vy }
}

/** 游標 T 秒後大概在哪（照現在的速度，最多往前猜 200px；停住了就是原地）。 */
function playLead(p, T) {
  if (!pointer || performance.now() - pointer.t > 250) return p
  const lim = 200 * config.scale
  return { x: p.x + clamp(pointer.vx * T, -lim, lim), y: p.y + clamp(pointer.vy * T, -lim, lim) }
}
