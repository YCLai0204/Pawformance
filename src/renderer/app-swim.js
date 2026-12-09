'use strict'

/*
 * 桌面上的吉祥物（index.html）：游泳類（綠蠵龜、鮭魚、白海豚）：工具列上的淺水、在畫面上游泳、跳出水面；低負載時吐泡泡
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 游泳類（綠蠵龜）

const WATER_DEPTH = 14     // 淺水的深度（px，乘上 scale），龜殼大概泡進一半
const WATER_WIDTH = 300    // 跟著綠蠵龜的那片淺水有多寬（px，乘上 scale）
const MAX_PARTICLES = 90

/**
 * 綠蠵龜的狀態：
 *   'land'   在工具列上爬（岸上）
 *   'water'  在工具列上的淺水裡游（身邊出現一片淺水，有波浪、漣漪、水花）
 *   'swim'   整個畫面模式：把整個畫面當成海，在畫面上游泳
 *   'leap'   跳出水面（有 leap 的水生動物）：畫一個弧線再落回淺水
 *   'fall'   被放開、或從整個畫面切回工具列時往下掉
 * 一直待在水裡的動物（aquatic）不會進 'land'。
 * 位置一樣用 actor.x / actor.lift（腹甲底部）。水生動物不會到其他視窗上。
 */
const turtle = {
  mode: 'land',
  water: 0,                // 身邊那片淺水現在有多明顯（0..1），下水、上岸時淡入淡出
  waterX: 0,               // 那片淺水在哪裡：在水裡時跟著游，上岸或游走後留在原地慢慢退掉
  timer: 6,                // 這個狀態還要待多久
  vx: 0,
  vy: 0,
  target: null,            // 游泳時要去的點 { x, y, kind: 'wander' | 'rest' }
  tilt: 0,
  flinch: 0,               // 被戳到嚇一跳
  boost: 0,                // 嚇一跳之後加速的剩餘時間
  particles: [],           // 水花、泡泡、漣漪（視窗座標）
  rippleT: 0,
  bubbleT: 0,
  seed: Math.random() * 100,
}

function swimFree() {
  return isSwimmer() && roamFree()
}

/** 工具列上那片淺水的深度（px）。 */
function waterDepth() {
  return (mascotDef().waterDepth || WATER_DEPTH) * config.scale
}

function setSwimPos(x, y) {
  actor.x = x
  actor.lift = groundY() - y
}

function addParticle(p) {
  if (turtle.particles.length >= MAX_PARTICLES) turtle.particles.shift()
  turtle.particles.push(p)
}

/** 在 (x, y) 濺起一陣水花，順便在水面留一圈漣漪。 */
function splash(x, y, n, power = 1) {
  const s = config.scale
  for (let i = 0; i < n; i++) {
    addParticle({
      kind: 'drop',
      x: x + rand(-14, 14) * s,
      y,
      vx: rand(-110, 110) * s * power,
      vy: -rand(110, 240) * s * power,
      r: rand(1.4, 2.8) * s,
      life: 1,
    })
  }
  addParticle({ kind: 'ripple', x, y: y + 1, r: 6 * s, life: 1 })
}

function stepParticles(dt) {
  const s = config.scale
  for (let i = turtle.particles.length - 1; i >= 0; i--) {
    const p = turtle.particles[i]
    if (p.kind === 'drop' || p.kind === 'dust') {
      p.vy += (p.kind === 'drop' ? 900 : 300) * s * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.life -= dt * (p.kind === 'drop' ? 1.1 : 1.6)
      if (p.kind === 'drop' && p.y > groundY()) p.life = 0
    } else if (p.kind === 'bubble') {
      p.y -= (22 + p.r * 5) * dt
      p.x += Math.sin(bird.time * 3 + p.r * 7) * 12 * s * dt
      p.life -= dt * 0.55
    } else if (p.kind === 'ripple') {
      p.r += 34 * s * dt
      p.life -= dt * 1.2
    }
    if (p.life <= 0) turtle.particles.splice(i, 1)
  }
}

const LEAP_GRAVITY = 900 // 跳出水面時的重力（px/s²，乘上 scale），比掉落時小，弧線才不會太急

/**
 * 跳出水面：往前上方畫一個弧線，負載越高跳越高。上面空間不夠就不跳，回傳有沒有跳。
 * 跟滑鼠玩的時候用 want 指定要跳多高（跳到游標那裡）。
 */
function startLeap(e, want) {
  const s = config.scale
  // 數值氣泡也要有地方放
  const room = groundY() - Math.max(cur.top, 0) - topH() - LABEL_ROOM
  const h = Math.min(want !== undefined ? want : mascotDef().leap.height * s * (0.75 + 0.5 * e), room)
  if (h < 20 * s) return false
  turtle.mode = 'leap'
  actor.vy = -Math.sqrt(2 * LEAP_GRAVITY * s * h)
  turtle.vx = actor.dir * Math.max(actor.speed, 110 * s)
  splash(actor.x, groundY() - waterDepth(), 10, 0.9)
  return true
}

/** 往 (tx, ty) 游過去（跟小鳥飛行一樣的轉向方式，但慢很多、轉得比較圓）。回傳離目標多遠。 */
function swimToward(tx, ty, maxV, dt, hyper, arrive) {
  let y = feetY()
  const dx = tx - actor.x
  const dy = ty - y
  const dist = Math.hypot(dx, dy) || 1
  const want = arrive ? Math.min(maxV, dist * 2 + 20) : maxV
  let dvx = (dx / dist) * want
  let dvy = (dy / dist) * want
  if (hyper > 0) {
    const wobble = hyper * 160 * Math.sin(bird.time * 5 + turtle.seed)
    dvx += (-dy / dist) * wobble
    dvy += (dx / dist) * wobble
  }
  const steer = 1.4 + 2 * hyper
  turtle.vx += (dvx - turtle.vx) * Math.min(1, dt * steer)
  turtle.vy += (dvy - turtle.vy) * Math.min(1, dt * steer)
  setSwimPos(actor.x + turtle.vx * dt, y + turtle.vy * dt)
  return dist
}

/** 游泳時挑下一個目的地：繞一繞，游夠了就回工具列的淺水休息。 */
function nextSwimTarget() {
  const m = halfW() + 6
  const top = cur.top + topH() + LABEL_ROOM
  if (turtle.timer <= 0) {
    turtle.target = { kind: 'rest', x: rand(cur.left + m, cur.right - m), y: groundY() }
    return
  }
  turtle.target = { kind: 'wander', x: rand(cur.left + m, cur.right - m), y: rand(top, groundY() - topH() * 2) }
}

function stepSwim(dt, load) {
  const s = config.scale
  const e = load / 100
  const hyper = clamp((load - 70) / 30, 0, 1)
  const m = halfW() + 6
  bird.time += dt // 借小鳥的時間軸給泡泡和亂游用
  stepParticles(dt)
  turtle.flinch = Math.max(0, turtle.flinch - dt * 1.5)
  if (turtle.boost > 0) turtle.boost -= dt
  const boost = turtle.boost > 0 ? 1.8 : 1

  // 被抓起來：四隻鰭肢亂划，身邊的水慢慢退掉
  if (drag && drag.moved) {
    turtle.mode = 'fall'
    turtle.vx = 0
    turtle.vy = 0
    turtle.water = approach(turtle.water, 0, dt * 2)
    turtle.tilt = approach(turtle.tilt, 0, dt * 4)
    actor.phase += dt * 14
    actor.speed = 0
    return
  }

  // 從整個畫面切回工具列時，游在半空中的就往下掉
  if (!swimFree() && turtle.mode === 'swim') turtle.mode = 'fall'

  if (fainted()) {
    // 累倒：在畫面上游的掉回工具列的淺水裡，之後肚子朝上浮著不動（跳到一半、掉到一半的照常落水）
    if (turtle.mode === 'swim') {
      turtle.mode = 'fall'
      actor.vy = 0
      turtle.vx = 0
    }
    if (turtle.mode === 'water' || turtle.mode === 'land') {
      actor.speed = 0
      turtle.water = approach(turtle.water, turtle.mode === 'water' ? 1 : 0, dt * 1.6)
      turtle.tilt = approach(turtle.tilt, 0, dt * 4)
      return
    }
  }

  if (stayPut() && (turtle.mode === 'water' || turtle.mode === 'land')) {
    // 打字、睡覺中：不游走（打字時在鍵盤上亂拍，在水裡的話鍵盤浮在水面上）
    actor.speed = 0
    actor.lift = 0
    turtle.water = approach(turtle.water, turtle.mode === 'water' ? 1 : 0, dt * 1.6)
    turtle.tilt = approach(turtle.tilt, 0, dt * 4)
    if (typingNow()) actor.phase += dt * (typingDef().style === 'front' ? 3 : 14) // 敲面前鍵盤的慢慢划，趴在鍵盤上的亂拍
    return
  }

  switch (turtle.mode) {
    case 'fall': {
      actor.vy += GRAVITY * dt
      actor.lift -= actor.vy * dt
      // 被丟出去的水平速度：拋物線落進水裡，撞到螢幕兩側或頂端就彈回來
      actor.x += turtle.vx * dt
      if (actor.x < cur.left + m) { actor.x = cur.left + m; turtle.vx = Math.abs(turtle.vx) * 0.5 }
      if (actor.x > cur.right - m) { actor.x = cur.right - m; turtle.vx = -Math.abs(turtle.vx) * 0.5 }
      const maxLift = groundY() - Math.max(cur.top, 0) - topH()
      if (actor.lift > maxLift) { actor.lift = maxLift; actor.vy = Math.abs(actor.vy) * 0.3 }
      if (Math.abs(turtle.vx) > 15) actor.dir = turtle.vx > 0 ? 1 : -1
      turtle.tilt = approach(turtle.tilt, 0, dt * 4)
      actor.phase += dt * 10
      if (actor.lift <= 0) {
        actor.lift = 0
        actor.vy = 0
        // 掉下來的時候順便下水，水花比較好看
        turtle.mode = 'water'
        turtle.waterX = actor.x
        turtle.timer = rand(4, 8)
        splash(actor.x, groundY() - waterDepth(), 14, 1.1)
        if (expanded) dropOnDisplay(cur.id)
      }
      return
    }

    case 'land': {
      if (mascotDef().aquatic) {
        // 魚不會上岸（例如從綠蠵龜換過來時還在岸上）：直接下水
        turtle.mode = 'water'
        turtle.waterX = actor.x
        turtle.timer = rand(8, 18)
        return
      }
      // 岸上爬得很慢；低負載時爬一爬就停下來
      turtle.water = approach(turtle.water, 0, dt * 1.2)
      turtle.tilt = approach(turtle.tilt, 0, dt * 4)
      let speed = (6 + 50 * Math.pow(e, 1.2) + 50 * hyper) * s * boost
      if (actor.pause > 0) {
        actor.pause -= dt
        speed = 0
      } else {
        if (e < 0.4 && Math.random() < dt * 0.25) actor.pause = rand(1, 3)
        if (Math.random() < dt * 0.05) actor.dir *= -1
      }
      actor.speed = approach(actor.speed, speed, dt * 60 * s)
      actor.x += actor.dir * actor.speed * dt
      if (actor.x < cur.left + m) { actor.x = cur.left + m; actor.dir = 1 }
      if (actor.x > cur.right - m) { actor.x = cur.right - m; actor.dir = -1 }
      // 每往前撐一下，走 22px
      actor.phase += (actor.speed * dt / (22 * s)) * Math.PI * 2
      actor.lift = 0
      turtle.timer -= dt
      if (turtle.timer <= 0) {
        // 下水：身邊冒出一片淺水，濺起水花
        turtle.mode = 'water'
        turtle.waterX = actor.x
        turtle.timer = rand(8, 18) * (1 + e)
        splash(actor.x + actor.dir * 20 * s, groundY() - waterDepth(), 12)
      }
      return
    }

    case 'water': {
      turtle.water = approach(turtle.water, 1, dt * 1.6)
      turtle.waterX = actor.x
      turtle.tilt = approach(turtle.tilt, 0, dt * 4)
      // 跟滑鼠玩的時候游快一點，才追得到游標底下
      const speed = Math.max(play.on ? 170 * s : 0, (22 + 130 * Math.pow(e, 1.1) + 110 * hyper) * s * boost)
      actor.speed = approach(actor.speed, speed, dt * 120 * s)
      if (Math.random() < dt * 0.08) actor.dir *= -1
      actor.x += actor.dir * actor.speed * dt
      if (actor.x < cur.left + m) { actor.x = cur.left + m; actor.dir = 1 }
      if (actor.x > cur.right - m) { actor.x = cur.right - m; actor.dir = -1 }
      actor.lift = 0
      actor.phase += dt * (3 + 5 * e + 4 * hyper) // 划水
      // 划水的漣漪；游得快的時候濺起水花
      turtle.rippleT -= dt
      if (turtle.rippleT <= 0) {
        turtle.rippleT = 0.55 - 0.3 * e
        addParticle({ kind: 'ripple', x: actor.x + actor.dir * 16 * s, y: groundY() - waterDepth() + 1, r: 5 * s, life: 1 })
      }
      if (e > 0.5 && Math.random() < dt * (1 + 4 * hyper)) splash(actor.x + actor.dir * 22 * s, groundY() - waterDepth(), 4, 0.7)
      const def = mascotDef()
      // 浮在水面換氣：從噴氣孔噴出一小撮水
      if (def.spout && Math.random() < dt * 0.12) {
        const bx = actor.x + actor.dir * def.spout.x * s
        const by = feetY() + def.spout.y * s
        for (let i = 0; i < 7; i++) addParticle({ kind: 'drop', x: bx, y: by, vx: rand(-40, 40) * s, vy: -rand(160, 260) * s, r: rand(1.2, 2.2) * s, life: 1 })
      }
      // 偶爾跳出水面，負載越高越常跳
      if (def.leap && Math.random() < dt * (0.03 + 0.2 * e + 0.3 * hyper) && startLeap(e)) return
      turtle.timer -= dt
      if (turtle.timer <= 0) {
        if (def.aquatic && !swimFree()) {
          // 一直待在水裡的動物不上岸，繼續游
          turtle.timer = rand(8, 18)
        } else if (swimFree()) {
          // 游出淺水，往上游到畫面上
          turtle.mode = 'swim'
          turtle.timer = rand(14, 30) * (1 - 0.4 * e)
          turtle.vx = actor.dir * actor.speed
          turtle.vy = -rand(60, 120) * s
          turtle.target = null
          splash(actor.x, groundY() - waterDepth(), 10)
        } else if (e < 0.6 || Math.random() < 0.3) {
          // 上岸：水慢慢退掉，身上滴下水珠（負載高時比較喜歡待在水裡）
          turtle.mode = 'land'
          turtle.timer = rand(8, 20) * (1 - 0.6 * e)
          for (let i = 0; i < 6; i++) addParticle({ kind: 'drop', x: actor.x + rand(-20, 20) * s, y: feetY() - rand(10, 24) * s, vx: rand(-20, 20) * s, vy: 0, r: rand(1.2, 2) * s, life: 1 })
        } else {
          turtle.timer = rand(6, 12)
        }
      }
      return
    }

    case 'swim': {
      turtle.water = approach(turtle.water, 0, dt * 1.5)
      if (!turtle.target) nextSwimTarget()
      const t = turtle.target
      turtle.timer -= dt
      // 跟滑鼠玩的時候游快一點，才追得上游標
      const maxV = Math.max(t.play ? 280 * s : 0, (55 + 220 * e + 180 * hyper) * s * boost)
      const dist = swimToward(t.x, t.y, maxV, dt, hyper, t.kind !== 'wander' && !t.dash)
      actor.speed = Math.hypot(turtle.vx, turtle.vy)
      if (Math.abs(turtle.vx) > 8) actor.dir = turtle.vx > 0 ? 1 : -1
      // 畫法是先左右翻再轉，所以正的角度不管朝哪邊都是頭朝下，不用再乘方向
      turtle.tilt = approach(turtle.tilt, clamp(turtle.vy / Math.max(1, maxV), -1, 1) * 0.5, dt * 3)
      actor.phase += dt * (2.2 + 4 * e + 4 * hyper) * boost
      // 身後一串泡泡
      turtle.bubbleT -= dt
      if (turtle.bubbleT <= 0) {
        turtle.bubbleT = rand(0.12, 0.3)
        addParticle({ kind: 'bubble', x: actor.x - actor.dir * 26 * s, y: feetY() - rand(6, 20) * s, r: rand(1.6, 3.6) * s, life: 1 })
      }
      // 邊界
      actor.x = clamp(actor.x, cur.left + m, cur.right - m)
      if (feetY() < cur.top + topH() + 10) setSwimPos(actor.x, cur.top + topH() + 10)
      if (feetY() > groundY()) setSwimPos(actor.x, groundY())

      if (t.kind === 'wander' && dist < 40) {
        turtle.target = null
      } else if (t.kind === 'rest' && dist < 6) {
        // 游回工具列，落進淺水裡休息
        turtle.mode = 'water'
        turtle.waterX = actor.x
        turtle.timer = rand(8, 16) * (1 - 0.4 * e)
        turtle.target = null
        setSwimPos(actor.x, groundY())
        splash(actor.x, groundY() - waterDepth(), 12)
      } else if (turtle.timer < -25 && !t.play) {
        turtle.target = null // 太久了還沒到（目標一直跑掉），換一個
      }
      return
    }

    case 'leap': {
      turtle.water = approach(turtle.water, 1, dt * 1.6)
      actor.vy += LEAP_GRAVITY * s * dt
      actor.lift -= actor.vy * dt
      actor.x += turtle.vx * dt
      if (actor.x < cur.left + m) { actor.x = cur.left + m; turtle.vx = Math.abs(turtle.vx); actor.dir = 1 }
      if (actor.x > cur.right - m) { actor.x = cur.right - m; turtle.vx = -Math.abs(turtle.vx); actor.dir = -1 }
      turtle.waterX = actor.x // 那片淺水跟著走，落水時才不會整片跳過去
      // 身體順著弧線：往上時頭朝上、往下時頭朝下（正的角度是頭朝下）
      turtle.tilt = clamp(Math.atan2(actor.vy, Math.abs(turtle.vx)), -1.2, 1.2)
      actor.speed = Math.abs(turtle.vx)
      actor.phase += dt * 9 // 在空中尾巴擺得很快
      if (actor.lift <= 0 && actor.vy > 0) {
        // 落回水裡
        actor.lift = 0
        actor.vy = 0
        turtle.mode = 'water'
        turtle.waterX = actor.x
        splash(actor.x, groundY() - waterDepth(), 14, 1.1)
      }
      return
    }

    default:
      turtle.mode = mascotDef().aquatic ? 'water' : 'land'
  }
}

/** 被戳到：嚇一跳、加速游走（海龜不會縮頭）。 */
function startleSwimmer(fromX) {
  turtle.flinch = 1
  turtle.boost = 1.4
  actor.pause = 0
  actor.dir = actor.x >= fromX ? 1 : -1
  if (turtle.mode === 'swim') {
    turtle.vx = actor.dir * 220 * config.scale
    turtle.target = null
  } else if (turtle.mode === 'water') {
    // 會跳的嚇一跳就跳出水面逃走
    const load = clamp(metrics.load || 0, 0, 100)
    if (!(mascotDef().leap && startLeap(load / 100))) splash(actor.x, groundY() - waterDepth(), 8)
  }
}

/**
 * 游泳類這一格的畫面：淺水（後）→ 動物 → 淺水（前）→ 水花泡泡；在畫面上游泳時身邊有一圈淡淡的水光。
 * 水和水花共用 turtle.js 的畫法，動物本身用各自的畫法。
 */
function renderSwimmer(now, rx, ry) {
  const art = ART.turtle
  const def = mascotDef()
  const s = config.scale
  const load = clamp(metrics.load || 0, 0, 100)
  const water = {
    x: turtle.waterX,
    width: WATER_WIDTH * s,
    surfaceY: groundY() - waterDepth(),
    groundY: groundY(),
    amount: turtle.water,
    time: now,
    scale: s,
  }
  art.drawWaterBack(ctx, water)
  if (turtle.mode === 'swim') {
    // 在畫面上游泳：身邊一圈淡淡的藍光，看起來像在水裡
    const g = ctx.createRadialGradient(rx, ry - 14 * s, 4 * s, rx, ry - 14 * s, 70 * s)
    g.addColorStop(0, `rgba(80, 170, 220, 0.16)`)
    g.addColorStop(1, 'rgba(80, 170, 220, 0)')
    ctx.fillStyle = g
    ctx.fillRect(rx - 72 * s, ry - 86 * s, 144 * s, 144 * s)
  }
  // 魚不會在岸上爬：掉下來的時候跟被抓著一樣扭來扭去
  const pose = drag && drag.moved ? 'held'
    : typingNow() && typingDef().pose ? typingDef().pose
      : turtle.mode === 'leap' ? 'leap'
        : turtle.mode === 'land' || turtle.mode === 'fall' ? (def.aquatic ? 'held' : 'land') : 'swim'
  ctx.save()
  ctx.translate(rx, ry)
  drawTypingProp(ctx)
  applyDizzySway(ctx, now)
  applyFaint(ctx)
  def.draw(ctx, {
    scale: s,
    dir: actor.dir,
    phase: actor.phase,
    pose,
    tilt: turtle.tilt,
    flinch: turtle.flinch,
    heat: clamp((load - 55) / 45, 0, 1),
    blink: Math.max(actor.blink, egg.faintK, sleep.k), // 累倒、睡覺時閉著眼
    shadow: turtle.water < 0.5 && actor.lift <= 0 && egg.faintK < 0.5 && !(typing.k > 0 && typingDef().style === 'stomp'),
    peck: typingNow() ? Math.max(typing.bash[0], typing.bash[1]) : 0, // 綠蠵龜用鼻子敲面前的鍵盤
    hat: holiday(), // 節日的帽子（holiday.js）
    time: now,
  })
  ctx.restore()
  art.drawWaterFront(ctx, water)
  art.drawParticles(ctx, turtle.particles, s)
  // 頭暈的星星在頭上、累倒冒的煙，畫在水的前面
  ctx.save()
  ctx.translate(rx, ry)
  drawDizzyStars(ctx, now)
  ctx.restore()
  drawFaintSmoke(now)
  drawTypingGlyphs()
  drawZzz(now)
  drawPlayFx()
  drawRpgFx(now)
}

/** 往 target 靠近，每秒最多 rate。 */
function approach(v, target, rate) {
  if (v < target) return Math.min(target, v + rate)
  return Math.max(target, v - rate)
}

// ---------------------------------------------------------------- 泡泡

function updateBubbles(dt, load) {
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i]
    b.y -= b.vy * dt
    b.x += Math.sin(b.y * 0.08) * 0.3
    b.alpha -= dt * 0.35
    if (b.alpha <= 0) bubbles.splice(i, 1)
  }
  if (!mascotDef().bubbles) return
  if (load < 30 && bubbles.length < 6 && Math.random() < dt * 1.6) {
    bubbles.push({
      x: (Math.random() - 0.5) * 10,
      y: -30,
      r: 1.6 + Math.random() * 2.6,
      vy: 10 + Math.random() * 14,
      alpha: 0.9,
    })
  }
}
