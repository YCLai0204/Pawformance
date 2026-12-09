'use strict'

/*
 * 桌面上的吉祥物（index.html）：飛行類（小鳥、黑面琵鷺）：走走跳跳、起飛降落、到處飛、停在標題列
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 飛行類（小鳥、黑面琵鷺）

function flyFree() {
  return isFlyer() && roamFree()
}

/** 飛行範圍（視窗座標，腳底的位置）。工具列模式就是視窗那一條，到處飛則是整台螢幕。 */
function flightBounds() {
  const m = halfW() + 6
  const top = Math.max(cur.top, 0) + topH() + LABEL_ROOM
  return { left: cur.left + m, right: cur.right - m, top, bottom: groundY() }
}

function groundPerch() {
  return { kind: 'ground', id: 'ground', wx: 0, y: groundY(), x1: cur.left, x2: cur.right }
}

/** 現在能停的地方：工具列上緣，加上（到處飛且有開的話）其他視窗沒被蓋住的標題列。 */
function surfaces() {
  const list = [groundPerch()]
  if (!flyFree() || !config.perchWindows) return list
  const minLen = halfW() * 2 + 10
  const minY = Math.max(cur.top, 0) + topH() + LABEL_ROOM
  for (const p of perchesScreen) {
    const y = p.y - winOrigin.y
    const x1 = Math.max(p.x1 - winOrigin.x, cur.left)
    const x2 = Math.min(p.x2 - winOrigin.x, cur.right)
    if (y < minY || y > groundY() - 20 || x2 - x1 < minLen) continue
    list.push({ kind: 'window', id: p.id, wx: p.wx - winOrigin.x, y, x1, x2 })
  }
  return list
}

/** 負載 → 精力（0..1）與過動程度（70% 以上才開始，100% 時 = 1）。 */
function energyOf(load) {
  return { e: Math.pow(load / 100, 0.9), hyper: clamp((load - 70) / 30, 0, 1) }
}

function rand(a, b) {
  return a + Math.random() * (b - a)
}

function takeoffDelay(e, hyper) {
  const base = flyFree() ? rand(4, 12) : rand(6, 15)
  return Math.max(0.4, base * (1 - 0.85 * Math.pow(e, 0.7)) * (1 - 0.5 * hyper))
}

function landOn(perch, x) {
  const m = halfW() + 4
  bird.mode = 'perch'
  bird.perch = perch
  bird.target = null
  bird.vx = 0
  bird.vy = 0
  bird.thrownT = 0
  bird.loop = -1
  bird.hopY = 0
  bird.hopV = 0
  actor.x = clamp(x, perch.x1 + m, perch.x2 - m)
  actor.lift = groundY() - perch.y
  bird.act = 'idle'
  bird.actT = rand(0.3, 1)
  const load = clamp(metrics.load || 0, 0, 100)
  const { e, hyper } = energyOf(load)
  bird.takeoffT = takeoffDelay(e, hyper)
}

function takeOff(awayX) {
  const load = clamp(metrics.load || 0, 0, 100)
  const { e } = energyOf(load)
  bird.mode = 'fly'
  bird.perch = null
  bird.target = null
  bird.flightT = 0
  bird.takeoffAt = bird.time
  bird.flights++
  bird.hopY = 0
  bird.hopV = 0
  bird.peck = 0
  bird.stretch = 0
  const dir = awayX === undefined ? (Math.random() < 0.5 ? -1 : 1) : actor.x >= awayX ? 1 : -1
  bird.vx = dir * rand(60, 140 + 200 * e)
  bird.vy = -rand(160, 240 + 220 * e)
  actor.dir = dir
  const { hyper } = energyOf(load)
  bird.route = flyFree()
    ? Math.floor(rand(1, 2.5 + 3 * e + 5 * hyper))
    : Math.floor(rand(0, 1.5 + 3 * e + 4 * hyper))
}

/** 下一個要飛去的點：先繞幾個空中的點，最後挑一個地方降落。 */
function nextTarget() {
  const b = flightBounds()
  if (bird.route > 0) {
    bird.route--
    const low = flyFree() ? b.top : Math.max(b.top, b.bottom - 220 * config.scale)
    bird.target = { x: rand(b.left, b.right), y: rand(low, b.bottom - 40), perch: null }
    return
  }
  const list = surfaces()
  // 用線段長度當權重，視窗的標題列多加一點，不然小鳥老是回到工具列
  const weights = list.map((s) => (s.x2 - s.x1) * (s.kind === 'window' ? 2.5 : 1))
  let r = Math.random() * weights.reduce((a, w) => a + w, 0)
  let pick = list[0]
  for (let i = 0; i < list.length; i++) {
    r -= weights[i]
    if (r <= 0) { pick = list[i]; break }
  }
  const m = halfW() + 4
  bird.target = { x: rand(pick.x1 + m, pick.x2 - m), y: pick.y, perch: pick }
}

/** 停著的地方還在不在、有沒有移動（視窗被拖走時跟著走）。 */
function refreshPerch() {
  const p = bird.perch
  if (!p) return null
  if (p.kind === 'ground') {
    const g = groundPerch()
    bird.perch = g
    return g
  }
  const m = halfW() + 4
  const candidates = surfaces().filter((s) => s.kind === 'window' && s.id === p.id)
  if (!candidates.length) return null
  // 同一個視窗可能被切成好幾段，挑小鳥腳下那一段（視窗水平移動的量要先加回去）
  const shifted = (s) => actor.x + (s.wx - p.wx)
  const found = candidates.find((s) => shifted(s) >= s.x1 + m * 0.5 && shifted(s) <= s.x2 - m * 0.5)
  if (!found) return null
  actor.x = clamp(shifted(found), found.x1 + m, found.x2 - m)
  bird.perch = found
  return found
}

function pickActivity(e, hyper) {
  const options = [
    ['idle', 3 - 2 * e],
    ['look', 2.5],
    ['walk', 2 + 3 * e],
    ['hop', 0.8 + 3 * hyper],
    ['peck', 1.5 * (1 - hyper)],
    ['preen', 1.4 * (1 - e)],
    ['stretch', 1 * (1 - e)],
    ['flutter', 0.4 + 3 * hyper],
  ]
  let r = Math.random() * options.reduce((a, [, w]) => a + Math.max(0, w), 0)
  let act = 'idle'
  for (const [name, w] of options) {
    r -= Math.max(0, w)
    if (r <= 0) { act = name; break }
  }
  bird.act = act
  bird.actT = rand(1, 3.5) * (1 - 0.55 * e)
  if (act === 'walk') bird.walkDir = Math.random() < 0.5 ? -1 : 1
  if (act === 'stretch') bird.stretchSide = Math.random() < 0.5 ? -1 : 1
  if (act === 'preen') bird.headTiltTarget = (Math.random() < 0.5 ? -1 : 1) * 0.7
}

function stepFly(dt, load) {
  const { e, hyper } = energyOf(load)
  bird.time += dt

  bird.squash = Math.max(0, bird.squash - dt * 5)
  bird.tailSwing = Math.sin(bird.time * (2 + 6 * e)) * (bird.mode === 'fly' ? 0.4 : 0.6)

  // 被抓起來：猛拍翅膀、腳亂踢
  if (drag && drag.moved) {
    bird.mode = 'fly'
    bird.perch = null
    bird.target = null
    bird.vx = 0
    bird.vy = 0
    bird.loop = -1
    bird.spread = approach(bird.spread, 1, dt * 8)
    bird.flap += dt * Math.PI * 2 * 9
    bird.tilt = approach(bird.tilt, 0, dt * 6)
    bird.look = approach(bird.look, 0, dt * 6)
    actor.phase += dt * 16
    return
  }

  if (fainted()) {
    // 累倒：飛在空中的直接掉下來，落地（或停著的地方）就躺著不動
    bird.loop = -1
    bird.hopY = 0
    bird.spread = approach(bird.spread, 0, dt * 4)
    if (bird.mode === 'fly') {
      bird.vy += GRAVITY * 0.7 * dt
      actor.x = clamp(actor.x + bird.vx * dt, cur.left + halfW(), cur.right - halfW())
      actor.lift -= bird.vy * dt
      if (actor.lift <= 0) landOn(groundPerch(), actor.x)
    } else {
      bird.act = 'idle'
      actor.speed = 0
    }
    return
  }

  if (sleepingNow() && bird.mode === 'perch') {
    stepPerchedSleeping(dt)
    return
  }
  if (typingNow() && bird.mode === 'perch') {
    stepPerchedTyping(dt)
    return
  }

  if (bird.mode === 'perch') stepPerched(dt, e, hyper)
  else stepFlying(dt, e, hyper)
}

function stepPerched(dt, e, hyper) {
  const p = refreshPerch()
  if (!p) {
    // 視窗關掉、被蓋住或移走：嚇一跳飛起來
    takeOff()
    return
  }
  const m = halfW() + 4
  actor.lift = groundY() - p.y

  bird.spread = approach(bird.spread, bird.act === 'flutter' ? 0.75 : 0, dt * 7)
  bird.tilt = approach(bird.tilt, 0, dt * 6)
  bird.loop = -1
  if (bird.act === 'flutter') bird.flap += dt * Math.PI * 2 * (5 + 6 * hyper)

  // 原地小跳
  if (bird.hopY > 0 || bird.hopV > 0) {
    bird.hopY += bird.hopV * dt
    bird.hopV -= 1500 * dt
    if (bird.hopY <= 0) {
      bird.hopY = 0
      bird.hopV = 0
      bird.squash = Math.max(bird.squash, 0.4)
    }
  }

  bird.actT -= dt
  if (bird.actT <= 0) pickActivity(e, hyper)

  // 東張西望
  bird.lookT -= dt
  if (bird.lookT <= 0) {
    bird.lookTarget = bird.act === 'walk' ? bird.walkDir : rand(-1, 1)
    bird.lookT = bird.act === 'look' ? rand(0.3, 0.9) : rand(1, 3)
    if (bird.act === 'look') bird.headTiltTarget = rand(-0.45, 0.45)
  }

  let pecking = 0
  let walking = false
  switch (bird.act) {
    case 'walk': {
      walking = true
      const speed = (25 + 110 * e + 140 * hyper) * config.scale
      actor.x += bird.walkDir * speed * dt
      if (actor.x <= p.x1 + m || actor.x >= p.x2 - m) bird.walkDir *= -1
      actor.dir = bird.walkDir
      bird.lookTarget = bird.walkDir
      actor.speed = speed
      actor.phase += (speed * dt / (STRIDE * config.scale)) * Math.PI * 2
      // 邊走邊小跳步，越亢奮跳越多
      if (bird.hopY === 0 && Math.random() < dt * (1.5 + 5 * e)) bird.hopV = rand(90, 150 + 120 * hyper)
      break
    }
    case 'hop':
      if (bird.hopY === 0 && Math.random() < dt * (3 + 6 * hyper)) {
        bird.hopV = rand(140, 220 + 150 * hyper)
        if (Math.random() < 0.4) actor.dir *= -1
      }
      break
    case 'peck':
      pecking = Math.max(0, Math.sin(bird.time * 12)) * (Math.sin(bird.time * 1.7) > -0.3 ? 1 : 0)
      bird.lookTarget = bird.look * 0.5
      break
    case 'preen':
      pecking = 0.35 + Math.sin(bird.time * 9) * 0.1
      bird.lookTarget = Math.sign(bird.headTiltTarget)
      break
    default:
      break
  }
  if (!walking) actor.speed = approach(actor.speed, 0, dt * 300)

  bird.peck = approach(bird.peck, pecking, dt * 14)
  bird.stretch = approach(bird.stretch, bird.act === 'stretch' && bird.actT > 0.4 ? 1 : 0, dt * 3)
  bird.fluff = approach(bird.fluff, bird.act === 'preen' || bird.act === 'idle' ? 0.6 * (1 - e) : 0, dt * 2)
  if (bird.act !== 'preen' && bird.act !== 'look') bird.headTiltTarget = 0
  bird.headTilt = approach(bird.headTilt, bird.headTiltTarget, dt * 4)
  bird.look = approach(bird.look, bird.lookTarget, dt * (4 + 6 * hyper))

  actor.x = clamp(actor.x, p.x1 + m, p.x2 - m)

  bird.takeoffT -= dt
  if (bird.takeoffT <= 0) takeOff()
}

/** 停著打字：站在鍵盤上踩、低頭啄、拍翅膀，不會飛走；停的視窗不見了就收起鍵盤飛走。 */
function stepPerchedTyping(dt) {
  const p = refreshPerch()
  if (!p) {
    stopTyping(true)
    takeOff()
    return
  }
  actor.lift = groundY() - p.y
  actor.speed = 0
  bird.act = 'idle'
  bird.hopY = 0
  bird.hopV = 0
  bird.loop = -1
  bird.takeoffT = Math.max(bird.takeoffT, 3) // 拍完了才會想飛
  const busy = Math.max(typing.bash[0], typing.bash[1])
  bird.peck = approach(bird.peck, busy, dt * 24)
  bird.spread = approach(bird.spread, typing.queue > 0 || busy > 0.3 ? 0.5 : 0, dt * 6)
  bird.flap += dt * Math.PI * 2 * 9
  bird.look = approach(bird.look, (typing.bash[1] - typing.bash[0]) * 0.6, dt * 10)
  bird.headTilt = approach(bird.headTilt, 0, dt * 4)
  bird.tilt = approach(bird.tilt, 0, dt * 6)
  bird.stretch = approach(bird.stretch, 0, dt * 8)
  bird.fluff = approach(bird.fluff, 0, dt * 4)
}

/** 停著睡覺：羽毛蓬起來、頭歪一邊低下來，不會飛走；停的視窗不見了就醒來飛走。 */
function stepPerchedSleeping(dt) {
  const p = refreshPerch()
  if (!p) {
    wakeUp(true)
    takeOff()
    return
  }
  actor.lift = groundY() - p.y
  actor.speed = 0
  bird.act = 'idle'
  bird.hopY = 0
  bird.hopV = 0
  bird.loop = -1
  bird.takeoffT = Math.max(bird.takeoffT, 3) // 醒來一下才會想飛
  // 躺在圓床上的：整隻往後倒、側躺在軟墊上、腳朝天、臉往上仰，肚子跟著呼吸一起一伏；站著睡的只低頭歪頭
  const k = sleep.k
  if (sleepDef().bed) {
    bird.fluff = approach(bird.fluff, 0.7, dt * 2)
    bird.peck = approach(bird.peck, 0, dt * 4)
    bird.headTilt = approach(bird.headTilt, 0.7 * k, dt * 2)
    bird.tilt = -1.5 * k
    bird.squash = k * (0.12 + Math.sin(performance.now() * 0.0025) * 0.06)
  } else {
    bird.fluff = approach(bird.fluff, 1, dt * 2)
    bird.peck = approach(bird.peck, 0.3 * k, dt * 2)
    bird.headTilt = approach(bird.headTilt, 0.25 * k, dt * 2)
    bird.tilt = approach(bird.tilt, 0, dt * 6)
  }
  bird.look = approach(bird.look, 0, dt * 4)
  bird.spread = approach(bird.spread, 0, dt * 6)
  bird.stretch = approach(bird.stretch, 0, dt * 6)
}

function stepFlying(dt, e, hyper) {
  const b = flightBounds()
  if (!bird.target) nextTarget()
  const t = bird.target
  bird.flightT += dt

  // 要降落的地方如果是視窗，視窗可能移動或不見了
  if (t.perch && t.perch.kind === 'window') {
    const s = surfaces().find((x) => x.kind === 'window' && x.id === t.perch.id && t.x >= x.x1 && t.x <= x.x2)
    if (!s) {
      bird.target = null
      return
    }
    t.y = s.y
    t.perch = s
  } else if (t.perch) {
    t.y = groundY()
    t.perch = groundPerch()
  }

  let y = feetY()
  const dx = t.x - actor.x
  const dy = t.y - y
  const dist = Math.hypot(dx, dy) || 1

  // 跟滑鼠玩的時候飛快一點，才追得上游標
  const maxV = Math.max(t.play ? 420 * config.scale : 0, (flyFree() ? 170 + 520 * e : 120 + 330 * e) + 260 * hyper)
  const want = t.perch ? Math.min(maxV, dist * 2.4 + 30) : maxV
  let dvx = (dx / dist) * want
  let dvy = (dy / dist) * want
  // 過動時飛得歪七扭八
  if (hyper > 0) {
    const wobble = hyper * 280 * Math.sin(bird.time * 8 + bird.seed)
    dvx += (-dy / dist) * wobble
    dvy += (dx / dist) * wobble
  }
  if (bird.thrownT > 0) {
    // 剛被丟出去：還沒回過神，先照拋物線飛一小段
    bird.thrownT -= dt
    bird.vy += GRAVITY * 0.7 * dt
  } else {
    const steer = 2.2 + 2.5 * e + 3 * hyper
    bird.vx += (dvx - bird.vx) * Math.min(1, dt * steer)
    bird.vy += (dvy - bird.vy) * Math.min(1, dt * steer)
  }

  actor.x += bird.vx * dt
  y += bird.vy * dt
  // 碰到邊界就彈回來
  if (actor.x < b.left) { actor.x = b.left; bird.vx = Math.abs(bird.vx) }
  if (actor.x > b.right) { actor.x = b.right; bird.vx = -Math.abs(bird.vx) }
  if (y < b.top) { y = b.top; bird.vy = Math.abs(bird.vy) }
  if (y > b.bottom) { y = b.bottom; bird.vy = -Math.abs(bird.vy) * 0.5 }
  actor.lift = groundY() - y

  const speed = Math.hypot(bird.vx, bird.vy)
  actor.speed = speed
  if (Math.abs(bird.vx) > 15) actor.dir = bird.vx > 0 ? 1 : -1

  // 往下滑翔時拍得慢，爬升或過動時拍得快
  const gliding = bird.vy > 60 && hyper < 0.3 && dist > 80
  const flapHz = (3.2 + 5 * e + 4 * hyper + (bird.vy < -40 ? 1.5 : 0)) * (gliding ? 0.35 : 1)
  bird.flap += dt * Math.PI * 2 * flapHz
  bird.spread = approach(bird.spread, 1, dt * 8)
  bird.tilt = approach(bird.tilt, clamp(bird.vx / Math.max(1, maxV), -1, 1) * 0.5, dt * 6)
  bird.look = approach(bird.look, actor.dir * 0.8, dt * 6)
  bird.headTilt = approach(bird.headTilt, 0, dt * 4)
  bird.peck = approach(bird.peck, 0, dt * 8)
  bird.stretch = approach(bird.stretch, 0, dt * 8)
  bird.fluff = approach(bird.fluff, 0, dt * 4)

  // 過動時偶爾翻個跟斗
  if (bird.loop >= 0) {
    bird.loop += dt * Math.PI * 2 / 0.75
    if (bird.loop >= Math.PI * 2) bird.loop = -1
  } else if (hyper > 0 && !t.perch && dist > 160 && Math.random() < dt * 0.7 * hyper) {
    bird.loop = 0
  }

  if (!t.perch && dist < 40 && !t.play) {
    nextTarget()
  } else if (t.perch && (dist < 8 || (bird.flightT > 12 && dist < 60))) {
    landOn(t.perch, t.x)
    bird.squash = 1
    bird.landAt = bird.time
    bird.landings++
    // 拖曳後放開、在工具列模式下落地：視窗縮回這台螢幕的底部
    if (expanded) dropOnDisplay(cur.id)
  } else if (bird.flightT > 20 && !t.play) {
    bird.route = 0 // 飛太久了（目標一直跑掉），直接找地方降落
    bird.target = null
    bird.flightT = 0
  }
}
