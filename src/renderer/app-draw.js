'use strict'

/*
 * 桌面上的吉祥物（index.html）：畫面：每一格把吉祥物、影子、粒子畫到畫布上；頭上的數值標籤
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

// ---------------------------------------------------------------- 畫面

function render(now) {
  const load = clamp(metrics.load || 0, 0, 100)
  const scale = config.scale
  const hat = holiday() // 節日（彩蛋）：戴什麼帽子、黑熊吃什麼點心

  let rx = actor.x
  let ry = feetY()
  let tilt = 0
  if (isFlyer()) {
    ry -= bird.hopY
    tilt = bird.tilt
    if (bird.loop >= 0) {
      // 翻跟斗：沿著一個圓繞一圈，身體跟著轉一整圈
      const a = bird.loop
      const R = 34 * scale
      rx += actor.dir * R * Math.sin(a)
      ry -= R * (1 - Math.cos(a))
      tilt -= actor.dir * a
    }
  }

  // 只清掉上一格和這一格畫到的範圍（螃蟹在牆上或倒掛時身體會往旁邊或往下長；食物另外算）
  const boxes = [{ x: rx - 220 * scale, y: ry - 240 * scale, w: 440 * scale, h: 400 * scale }]
  const foodSpots = drawableFoods()
  for (const p of foodSpots) boxes.push({ x: p.x - 30 * scale, y: p.y - 40 * scale, w: 60 * scale, h: 46 * scale })
  if (egg.claw) boxes.push({ x: egg.claw.x - 30 * scale, y: egg.claw.y - 30 * scale, w: 60 * scale, h: 60 * scale })
  if (roe) {
    const x = toWX(roe.sx)
    boxes.push({ x: x - (ROE_POOL / 2 + 30) * scale, y: groundY() - 60 * scale, w: (ROE_POOL + 60) * scale, h: 66 * scale })
  }
  if (feast) {
    // 鮭魚的淺水、跳出水面的弧線，一直到黑熊那裡
    const a = toWX(feast.poolSX)
    const x1 = Math.min(a, actor.x) - (WATER_WIDTH / 2 + 40) * scale
    const x2 = Math.max(a, actor.x) + (WATER_WIDTH / 2 + 40) * scale
    boxes.push({ x: x1, y: groundY() - 220 * scale, w: x2 - x1, h: 228 * scale })
  }
  if (scene) {
    // 動物之間的互動：客人和吉祥物之間，高度跟著兩隻實際的位置走（琵鷺飛多高就清到多高，才不會留下殘影）
    const g = toWX(scene.gsx)
    const x1 = Math.min(g, actor.x) - 260 * scale
    const x2 = Math.max(g, actor.x) + 260 * scale
    const top = Math.min(groundY() - Math.max(0, scene.glift || 0) - 150 * scale, feetY() - topH() - 60 * scale)
    boxes.push({ x: x1, y: top, w: x2 - x1, h: groundY() + 12 * scale - top })
  }
  if (egg.envelopes.length) {
    // 春節跳出來的紅包
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const p of egg.envelopes) {
      x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y)
    }
    const r = 16 * scale
    boxes.push({ x: x1 - r, y: y1 - r, w: x2 - x1 + r * 2, h: y2 - y1 + r * 2 })
  }
  if (isSwimmer() && turtle.water > 0.01) {
    // 淺水上岸後會留在原地慢慢退掉，可能已經不在烏龜身邊
    const w = WATER_WIDTH * scale
    boxes.push({ x: turtle.waterX - w / 2 - 4, y: groundY() - waterDepth() - 8 * scale, w: w + 8, h: waterDepth() + 12 * scale })
  }
  if ((isSwimmer() || feast) && turtle.particles.length) {
    // 水花和泡泡可能飛得比較遠，另外框起來
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const p of turtle.particles) {
      const r = (p.r || 3) + 4 * scale
      x1 = Math.min(x1, p.x - r); y1 = Math.min(y1, p.y - r); x2 = Math.max(x2, p.x + r); y2 = Math.max(y2, p.y + r)
    }
    boxes.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 })
  }
  // 撲到游標的「啪」可能離吉祥物有點遠
  for (const f of play.fx) boxes.push({ x: f.x - 40 * scale, y: f.y - 40 * scale, w: 80 * scale, h: 80 * scale })
  const fxBox = rpgFxBox() // 冒險模式的提示在頭上，飛起來的時候可能超出身體那一塊
  if (fxBox) boxes.push(fxBox)
  if (lastBox) for (const b of lastBox) ctx.clearRect(b.x, b.y, b.w, b.h)
  else ctx.clearRect(0, 0, viewW, viewH)
  for (const b of boxes) ctx.clearRect(b.x, b.y, b.w, b.h)
  lastBox = boxes

  // 視窗頂端偷偷放的食物
  for (const p of foodSpots) {
    ctx.save()
    ctx.translate(p.x, p.y)
    mascotDef().food(ctx, { scale, time: now, holiday: hat })
    ctx.restore()
  }
  drawLooseClaw()
  drawRoe(now)
  drawFeast(now)
  drawScene(now)
  drawEnvelopes()

  if (isSwimmer()) {
    renderSwimmer(now, rx, ry)
    return
  }

  ctx.save()
  if (mascotUnderTaskbar()) {
    // 螃蟹被琵鷺從工具列後面夾上來：只畫工具列上緣以上
    ctx.beginPath()
    ctx.rect(0, 0, viewW, groundY())
    ctx.clip()
  }
  ctx.translate(rx, ry)

  if (isFlyer()) {
    const flying = bird.mode === 'fly'
    const carried = !!(drag && drag.moved)
    drawTypingProp(ctx)
    const inBed = drawBedBack(ctx, now) // 小鳥睡覺的圓床：後半圈在後面，小鳥躺上去
    applyDizzySway(ctx, now)
    applyFaint(ctx)
    mascotDef().draw(ctx, {
      inBed: inBed && sleep.k > 0.3, // 躺在床上：尾巴藏在床裡不畫，腳朝天
      scale,
      phase: actor.phase,
      bob: actor.bob,
      bobAmp: 0, // 不再一直左右搖頭，頭的動作只剩轉頭、歪頭、啄
      flap: bird.flap,
      spread: bird.spread,
      tilt,
      look: bird.look,
      headTilt: bird.headTilt,
      peck: bird.peck,
      stretch: bird.stretch,
      stretchSide: bird.stretchSide,
      fluff: bird.fluff,
      squash: bird.squash,
      legs: carried ? 'dangle' : flying ? 'tuck' : inBed && sleep.k > 0.3 ? 'up' : bird.act === 'walk' && actor.speed > 1 ? 'walk' : 'stand',
      speed: actor.speed,
      dir: actor.dir,
      tailSwing: bird.tailSwing,
      heat: clamp((load - 55) / 45, 0, 1),
      blink: Math.max(actor.blink, egg.faintK, sleep.k), // 累倒、睡覺時閉著眼
      shadow: !flying && bird.hopY === 0 && egg.faintK < 0.5 && typing.k <= 0 && !inBed, // 站在鍵盤上、躺在床上時影子是它們的
      hat, // 節日的帽子（holiday.js）
      time: now,
    })
    if (inBed) {
      ctx.restore() // 回到床腳的高度，蓋上被子、畫床尾板
      drawBedFront(ctx, now)
    }
    drawDizzyStars(ctx, now)
    ctx.restore()
    drawFaintSmoke(now)
    drawTypingGlyphs()
    drawZzz(now)
    drawPlayFx()
    drawRpgFx(now)
    return
  }

  if (crawlFree()) {
    // 繞著身體中心轉：貼在牆上、倒掛在天花板、在空中翻正
    const c = crawlCenter()
    ctx.translate(c.x - rx, c.y - ry)
    ctx.rotate(crawl.angle)
    ctx.translate(0, topH() * 0.5)
  } else if (actor.tumble) {
    // 在工具列模式被丟出去：繞著身體中心在空中翻滾
    ctx.translate(0, -topH() * 0.5)
    ctx.rotate(actor.tumble)
    ctx.translate(0, topH() * 0.5)
  }

  if (bubbles.length && mascotDef().bubbles) drawBubbles(ctx, bubbles, scale)

  drawTypingProp(ctx)
  applyDizzySway(ctx, now)
  applyFaint(ctx)
  applyPlayCrouch(ctx, now)
  const pose = poseOverride || (typingNow() && typingDef().pose) || (sleepingNow() && sleepDef().pose) || crawlPose()
  const hands = typingNow() && typingDef().style === 'hands'
  mascotDef().draw(ctx, {
    // 打字時用手拍鍵盤（螃蟹、黑熊）：兩隻手壓下去到幾成，鍵盤交給畫法畫在身體和手中間；
    // 螃蟹睡覺時兩隻螯垂在地上（跟拍鍵盤同一套畫法）
    bash: hands ? typing.bash : sleepingNow() && sleepDef().bash ? sleepDef().bash.map((b) => 0.5 + (b - 0.5) * sleep.k) : undefined, // 0.5 跟平常的高度差不多，睡著時慢慢垂下去
    prop: hands ? typingProp() : null,
    holding: feast && feast.phase === 'eat' ? 'salmon' : null, // 黑熊吃鮭魚（彩蛋）
    hat, // 節日的帽子（holiday.js）
    holiday: hat,
    scale,
    load,
    pose,
    // 在空中、被抓著、累倒時沒有影子（不然會跟著身體一起翻）
    shadow: pose !== 'fall' && pose !== 'held' && egg.faintK < 0.5,
    curl: mascotDef().curl ? actor.ballK : undefined,
    wall: wallSide(),
    look: actor.look,
    lookY: actor.lookY,
    phase: actor.phase,
    speed: actor.speed,
    dir: actor.dir,
    heat: clamp((load - 55) / 45, 0, 1),
    blink: Math.max(actor.blink, egg.faintK, sleep.k), // 累倒、睡覺時閉著眼
    time: now,
    // 甩掉的螯（彩蛋）：最後 CLAW_REGROW 秒慢慢長回來
    lostClaw: egg.clawGone > 0 ? egg.clawSide : 0,
    regrow: clamp(1 - egg.clawGone / CLAW_REGROW, 0, 1),
  })
  if (!hands && typing.poof > 0 && typingDef().style === 'hands') {
    // 用手拍的鍵盤是畫法畫的，收完就不畫了；剩下的那團煙在這裡補完
    ctx.save()
    ctx.scale(scale, scale)
    KB.drawPoof(ctx, { w: typingDef().w, t: 1 - typing.poof })
    ctx.restore()
  }
  drawDizzyStars(ctx, now)
  ctx.restore()
  drawFaintSmoke(now)
  drawTypingGlyphs()
  drawZzz(now)
  drawPlayFx()
  drawRpgFx(now)
}

/**
 * 爬行類現在的姿勢，給畫法參考（螃蟹不分）：
 * 'walk' 站在地上或視窗上 | 'climb' 貼在牆上或視窗側邊 | 'ceiling' 倒掛 | 'fall' 在空中 | 'held' 被抓著
 * | 'sit' 坐在視窗上 | 'eat' 坐著吃東西（攀爬型才有）| 'run' 負載高時在地上衝刺（有設定 run 的才有）
 * | 'curl' 被戳到捲成球（有設定 curl 的才有）
 */
function crawlPose() {
  if (drag && drag.moved) return 'held'
  if (!crawlFree()) return actor.lift > 0 ? 'fall' : rolling() ? 'run' : curled() ? 'curl' : groundPose()
  if (crawl.mode === 'held') return 'held'
  if (crawl.mode === 'fall') return 'fall'
  if (rolling()) return 'run' // 連點後捲成球滾走（彩蛋），用衝刺時滾動的畫法
  if (curled()) return 'curl'
  // 坐著、吃東西只在停下來時才畫，移動中一定是走路的姿勢
  const still = actor.speed < 5
  if (crawl.eatT > 0 && still) return 'eat'
  if (crawl.sitT > 0 && crawl.ny < -0.7 && still) return 'sit'
  if (crawl.ny > 0.7) return 'ceiling'
  if (Math.abs(crawl.nx) > 0.7) return 'climb'
  return groundPose()
}

const BALL_POSES = ['curl', 'held', 'fall', 'run'] // 有 curl 的動物在這些姿勢時是一顆球
const CURL_TIME = 0.35 // 捲起來、打開各要幾秒

/** 正捲成一顆球（有設定 curl 的動物才會）。 */
function curled() {
  return actor.curl > 0 && !!mascotDef().curl
}

/** 被戳到：捲成球縮著；扒在牆上的話手一放就掉下去。 */
function curlUp() {
  actor.curl = rand(2.5, 4)
  actor.speed = 0
  if (crawlFree() && crawl.mode === 'walk' && wallSide()) crawlFall(crawl.nx * 60, 0)
}

/** 在地上（工具列、視窗頂端）時是走路還是衝刺；停下來時一樣站著。 */
function groundPose() {
  return actor.running && mascotDef().run && actor.speed > 5 ? 'run' : 'walk'
}

// ---------------------------------------------------------------- 數值標籤

// 標籤上一次設定的值：沒變就不去動 DOM，不然每一格都會讓 Windows 重新合成畫面
const labelState = { visible: null, text: null, source: null, hue: null, transform: null, width: 120 }

function setLabelVisible(v) {
  if (labelState.visible === v) return
  labelState.visible = v
  label.classList.toggle('visible', v)
}

function updateLabel() {
  const show = config.showLabel || pinned || hovering
  const text = show ? labelText() : ''
  if (!text) {
    // 設定裡標籤的項目全部關掉，就算滑鼠移上來也沒東西可以顯示
    setLabelVisible(false)
    return
  }

  if (labelState.text !== text) {
    labelState.text = text
    label.textContent = text
    labelState.width = label.offsetWidth || 120 // 文字變了才重新量寬度
  }
  if (labelState.source !== config.source) {
    labelState.source = config.source
    label.dataset.source = config.source
  }
  const hue = String(Math.round(loadToHue(clamp(metrics.load || 0, 0, 100))))
  if (labelState.hue !== hue) {
    labelState.hue = hue
    label.style.setProperty('--hue', hue)
  }

  const w = labelState.width
  const a = labelAnchor()
  const lx = Math.max(cur.left + 6, Math.min(cur.right - w - 6, a.x - w / 2))
  const transform = `translate(${Math.round(lx)}px, ${Math.round(a.y)}px)`
  if (labelState.transform !== transform) {
    labelState.transform = transform
    label.style.transform = transform
  }
  setLabelVisible(true)
}

/**
 * 數值標籤的文字，項目照設定視窗「標籤上顯示」選的。
 * 溫度讀不到就不顯示；GPU 使用率讀不到（沒有計數器的電腦）、顯示卡記憶體（內顯）、電池（桌機）沒有就不顯示，不會一直掛著 N/A。
 */
function labelText() {
  const F = window.Format
  const cpu = metrics.cpu || {}
  const gpu = metrics.gpu || {}
  const part = (name, showLoad, load, temp) => {
    const bits = []
    if (showLoad) bits.push(F.percent(load))
    const t = config.labelTemp && F.temp(temp, '°')
    if (t) bits.push(t)
    return bits.length ? `${name} ${bits.join(' ')}` : null
  }
  const parts = [
    part('CPU', config.labelCpu, cpu.load, cpu.temp),
    part('GPU', config.labelGpu && F.has(gpu.load), gpu.load, gpu.temp),
  ]
  const mem = metrics.mem || {}
  if (config.labelMem) parts.push(`RAM ${F.percent(mem.load)}`)
  // 好幾張獨立顯卡時一張一段：「VRAM 3.1 / 8.0 GB、1.2 / 4.0 GB」
  const vram = Array.isArray(gpu.vram) ? gpu.vram : []
  if (config.labelVram && vram.length) parts.push(`VRAM ${vram.map((v) => F.usedOfTotal(v.used, v.total)).join('、')}`)
  const battery = config.labelBattery && F.battery(metrics.battery, '⚡')
  if (battery) parts.push(`電池 ${battery}`)
  const net = metrics.net || {}
  if (config.labelDown) parts.push(`↓ ${F.netSpeed(net.down)}`)
  if (config.labelUp) parts.push(`↑ ${F.netSpeed(net.up)}`)
  return parts.filter(Boolean).join('　')
}

/** 數值標籤要放的位置：x 是中心，y 是上緣（倒掛在天花板時放在身體下面，其他時候放在身體上面）。 */
function labelAnchor() {
  if (crawlFree()) {
    const c = crawlCenter()
    return { x: c.x, y: crawl.ny > 0.5 ? c.y + topH() * 0.5 + 8 : Math.max(2, c.y - topH() * 0.5 - 26 - typingLift()) }
  }
  const birdHop = isFlyer() ? bird.hopY : 0
  return { x: actor.x, y: Math.max(2, feetY() - birdHop - topH() - 26 - typingLift() - bedLift()) }
}
