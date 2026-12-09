'use strict'

/*
 * 桌面上的吉祥物（index.html）：吉祥物清單（MASCOT_DEFS）、造型包的角色登記成吉祥物（skinMascotDef）、畫布和共用常數、目前的狀態（actor）
 *
 * 吉祥物視窗的程式分成好幾個檔案，index.html 照這個順序載入，共用同一個最外層（不是模組）：
 * app-defs.js、app-loop.js、app-crawl.js、app-fly.js、app-swim.js、app-draw.js、app-eggs.js、app-fun.js、app.js。
 * 載入時馬上執行的程式只能用到前面檔案的東西；事件、主程序的訊息、主迴圈都在 app.js 最後才開始。
 */

const { drawBubbles, loadToHue } = window.CrabArt
const ART = window.MascotArt || {}

/**
 * 吉祥物清單。engine 決定動作方式：
 *   'crawl'  像螃蟹：在工具列上走，整個畫面時沿著螢幕四周爬、跳到視窗上沿著視窗爬
 *   'fly'    像小鳥：走走跳跳、起飛降落，整個畫面時到處飛、停在標題列
 *   'swim'   像綠蠵龜：在工具列上爬、偶爾下到淺水裡游，整個畫面時在畫面上游泳（水生動物不會到其他視窗上）
 * halfW / top 是 scale = 1 時的半寬與從腳底往上的高度（邊界、滑鼠命中、標籤位置用），
 * speed 是相對於螃蟹的移動速度，stride 是走幾 px 算一步（沒寫就跟螃蟹一樣），bubbles 是低負載時吐泡泡。
 * climber 是「攀爬型」的爬行（像黑熊爬樹）：不倒掛、牆只爬到一半，要從視窗側邊爬上去，
 * 所以只去底部貼近工具列、搆得到的視窗；food 是畫食物的方法，有的話會在沒被移動的視窗上偷偷放食物。
 * foodReach 是吃東西時嘴巴離腳底中心多遠（scale = 1 時）：有的話會停在食物旁邊、面向食物吃，
 * 食物吃的時候留在原地照常畫（像穿山甲舔蟻丘）；沒有的話走到食物正上方拿起來吃（像黑熊捧著吃）。
 * run 是負載高時改用四腳衝刺：負載到 on% 開始、掉到 off% 以下才停（避免在門檻附近一直切換），速度乘上 boost。
 * 游泳類的選項：aquatic 是一直待在水裡、不會上岸（魚、海豚），工具列上永遠有一片淺水跟著；
 * waterDepth 是那片淺水多深（scale = 1 時的 px，沒寫就是 WATER_DEPTH）；leap 是偶爾跳出水面（height 是多高），
 * 被戳到也會跳；spout 是浮在水面時偶爾從噴氣孔噴水（位置是畫法的 blowhole）。
 * curl 是被戳到時捲成一顆球（像穿山甲）：原地縮著不動，過幾秒才打開；扒在牆上時會直接掉下去。
 * loseClaw 是被拖著用力甩之後會甩掉一隻螯、過一陣子再長回來（彩蛋，像螃蟹）。
 * faintFlip 是滿載累倒時翻成肚子朝天（像螃蟹、穿山甲），沒有的話往後倒、側躺。
 * 有 curl 的動物被抓著、在空中、衝刺時也是一顆球（BALL_POSES），捲起來、打開的過程由畫法依 curl 參數（0..1）畫。
 * typing 是使用者一直打字時怎麼拍鍵盤（見「打字時拍鍵盤」那一段）：style 是用手拍、站上去踩、還是放在面前，
 * w 是鍵盤多寬，pose 是拍的時候給畫法的姿勢，x 是放在面前時離腳底中心多遠（都是 scale = 1 時）。
 * sleep 是太久沒動作時怎麼睡（見「太久沒動作就去睡覺」那一段）：pose 是睡覺的姿勢，bash 是螃蟹的螯垂下來，
 * bed 是變出一張軟綿綿的圓床躺在上面睡（小鳥）；沒寫的就原地閉眼睛睡。
 *
 * 新增動物：寫一支畫法（掛到 window.MascotArt，見 bear.js），在 index.html 載入，
 * 在這裡加一筆，主程序與設定視窗的 MASCOTS 也各加一筆。
 */
const MASCOT_DEFS = {
  crab: {
    engine: 'crawl',
    halfW: 58,
    top: 68,
    speed: 1,
    bubbles: true,
    faintFlip: true,
    loseClaw: true,
    typing: { style: 'hands', w: 104 },
    sleep: { bash: [0.95, 0.95] }, // 兩隻螯垂在地上
    draw: (c, o) => window.CrabArt.drawCrab(c, { ...o, hue: loadToHue(o.load) }),
  },
  bird: { engine: 'fly', halfW: 46, top: 74, typing: { style: 'stomp', w: 84 }, sleep: { bed: true }, draw: window.BirdArt.drawBird },
  bear: {
    engine: 'crawl',
    climber: true,
    halfW: 36,
    top: 84,
    speed: 0.75,
    stride: 70,
    draw: ART.bear && ART.bear.draw,
    food: ART.bear && ART.bear.drawFood,
    run: { on: 50, off: 45, boost: 1.5 },
    typing: { style: 'hands', w: 66, pose: 'type' },
    sleep: { pose: 'sit' }, // 坐著打瞌睡
  },
  spoonbill: { engine: 'fly', halfW: 48, top: 86, typing: { style: 'stomp', w: 88 }, draw: ART.spoonbill && ART.spoonbill.draw },
  turtle: { engine: 'swim', halfW: 44, top: 32, typing: { style: 'front', w: 52, x: 70 }, draw: ART.turtle && ART.turtle.draw }, // 伸長脖子用鼻子敲面前的鍵盤
  salmon: {
    engine: 'swim',
    aquatic: true,
    halfW: 38,
    top: 32,
    waterDepth: 20,
    leap: { height: 70 },
    typing: { style: 'stomp', w: 84, pose: 'held' },
    draw: ART.salmon && ART.salmon.draw,
  },
  dolphin: {
    engine: 'swim',
    aquatic: true,
    halfW: 52,
    top: 44,
    waterDepth: 20,
    leap: { height: 110 },
    spout: ART.dolphin && ART.dolphin.blowhole,
    typing: { style: 'stomp', w: 108, pose: 'held' },
    draw: ART.dolphin && ART.dolphin.draw,
  },
  pangolin: {
    engine: 'crawl',
    climber: true,
    curl: true,
    faintFlip: true,
    halfW: 48,
    top: 40,
    speed: 0.6,
    stride: 30,
    draw: ART.pangolin && ART.pangolin.draw,
    food: ART.pangolin && ART.pangolin.drawFood,
    foodReach: 58, // 要跟 pangolin.js 的 MOUND_X 一致
    run: { on: 60, off: 55, boost: 1.6 },
    typing: { style: 'front', w: 42, x: 66, pose: 'eat' }, // 低頭伸舌頭舔面前的鍵盤，跟舔白蟻窩一樣
    sleep: { pose: 'curl' }, // 真的穿山甲就是捲成一顆球睡覺
  },
}

// ---------------------------------------------------------------- 造型包的角色

/**
 * 造型包的角色（docs/skins.md「桌面上的造型包角色」）：走路型（crawl）的動作。有給圖的動作才會做：
 *   climb + hang：像螃蟹，沿著螢幕四周和視窗爬、倒掛在天花板（圖跟著牆轉）
 *   只有 climb：像黑熊（climber），身體直立扒著牆、從視窗側邊爬上去坐著（sit）
 *   都沒有：只在工具列上走（主程序的 freeRoam 擋掉整個畫面活動）
 * 飛行型（move 是 fly，有 fly 的圖）用小鳥那套（fly）：起飛、繞圈、降落，整個畫面時到處飛、停在標題列；
 * 起飛、降落有 takeoff／land 的圖就用，沒有就用 fly（見 skinFlyAnim）。
 * 游泳型（move 是 swim，有 swim 的圖）用綠蠵龜那套（swim）：在工具列上爬、下到淺水裡游，整個畫面時把畫面當成海；
 * aquatic 的一直待在水裡（像魚），有 leap 的圖會偶爾跳出水面、被戳到也會跳（見 skinSwimAnim）。
 * 大小是 pack.json 的 size（scale = 1 時頭頂離腳底多高）。
 */
function skinMascotDef(c) {
  const pack = c.id.split(':')[0]
  const fly = c.move === 'fly'
  const swim = c.move === 'swim'
  return {
    engine: fly ? 'fly' : swim ? 'swim' : 'crawl',
    pack,
    anims: c.anims,
    climber: c.move === 'walk' && !!c.anims.climb && !c.anims.hang,
    noRoam: c.move === 'walk' && !c.anims.climb, // 沒有爬牆的圖只在工具列上走（同主程序的 packCanRoam）
    aquatic: swim && c.aquatic,
    waterDepth: swim && c.aquatic ? 20 : undefined, // 魚泡在深一點的水裡（同鮭魚、海豚）
    leap: swim && c.anims.leap ? { height: Math.round(c.size * 2) } : undefined,
    halfW: Math.round(c.size * 0.45),
    top: c.size,
    speed: 0.9,
    stride: Math.max(20, Math.round(c.size * 0.5)),
    // 走路型：鍵盤放在面前；飛行型跟小鳥一樣站上去踩（停在標題列上時面前不一定放得下）。有 type 的圖就用
    typing: fly
      ? { style: 'stomp', w: Math.max(60, Math.round(c.size * 1.1)), pose: 'type' }
      : { style: 'front', w: 52, x: Math.round(c.size * 0.45) + 34, pose: 'type' },
    sleep: { pose: 'sleep' },
    draw: (cx, o) => drawSkinMascot(c, pack, cx, o),
  }
}

let lastPokeAt = -Infinity // 上一次被戳的時間（造型包的角色播 startle 用）

/**
 * 造型包角色的動畫時鐘：每一格照播放速度累加（同原本的動物用 actor.phase 累加）。
 * 不能用「頁面開了多久 × 速度」：走路的速度跟著負載每一格都在變，頁面開久了乘起來差一點點就跳好幾格，看起來一直抖。
 */
const skinClock = { t: 0, last: 0 }
const STARTLE_MS = 700

/**
 * 造型包角色是不是站在地上：被戳、頭暈、累倒的圖是站著畫的，扒著牆、倒掛、在空中、被抓著、飛著的時候不用，
 * 照原本的動作畫（2026-12-07 修：原本爬牆時被戳，會在牆上播站著的圖）。
 */
function skinGrounded(c, pose) {
  if (c.move === 'fly') return bird.mode !== 'fly'
  if (c.move === 'swim') return turtle.mode === 'land' || turtle.mode === 'water'
  return !['climb', 'ceiling', 'fall', 'held'].includes(pose)
}

/** 照姿勢挑造型包的動作，沒有的用最接近的代替（docs/skins.md「基本動作」的表）。 */
function drawSkinMascot(c, pack, cx, o) {
  const a = c.anims
  const fly = c.move === 'fly'
  const swim = c.move === 'swim'
  let anim = a.idle
  let rate = 1
  let clock = null // 不照時間播的（拍翅膀跟著翅膀的速度、起飛降落從頭播一次）
  let once = false
  let seed = 0
  let dir = o.dir || 1
  const now = performance.now()
  // 先看特別的狀態（有給圖才用；沒給圖的話頭暈、累倒照原本的晃動、倒下效果，這裡畫一般的動作）
  const held = o.pose === 'held' || o.legs === 'dangle'
  // 撲游標：走路型撲出去在空中的那一段（姿勢是 fall）才用，落地滑一下就換回一般的；飛的、游的整段都用
  const pouncing = play.on && play.phase === 'go' && a.pounce && !held && (fly || swim || o.pose === 'fall')
  const special = pouncing ? a.pounce
    : held || !skinGrounded(c, o.pose) ? null
      : egg.faintK > 0.3 && a.faint ? a.faint
        : egg.dizzy > 0 && a.dizzy ? a.dizzy
          : now - lastPokeAt < STARTLE_MS && a.startle ? a.startle
            : null
  if (special) {
    anim = special
    if (anim === a.startle) seed = lastPokeAt // 被戳：每戳一次挑一次版本；站著、走路每播完一輪換一次
  } else if (fly) {
    ({ anim, rate, clock, once, seed } = skinFlyAnim(a, o))
  } else if (swim) {
    ({ anim, rate } = skinSwimAnim(a))
  } else switch (o.pose) {
    case 'held': anim = a.held || a.fall || a.idle; break
    case 'fall': anim = a.fall || a.held || a.idle; break
    case 'run':
      anim = a.run || a.walk
      rate = a.run ? 1 : 1.8
      break
    case 'sleep':
      anim = a.sleep || a.idle
      rate = a.sleep ? 1 : 0.4
      break
    case 'type': anim = a.type || a.idle; break
    case 'climb':
      anim = a.climb || a.walk
      if (mascotDef().climber && o.wall) dir = o.wall // 扒著牆：臉朝牆
      break
    case 'ceiling': anim = a.hang || a.climb || a.walk; break
    case 'sit': anim = a.sit || a.idle; break
    default:
      if (o.speed > 1) {
        anim = a.walk
        rate = 0.6 + Math.min(2, o.speed / 120) // 負載越高走越快，腳也擺越快
      }
  }
  const h = c.size * o.scale
  // 影子只在地面、視窗頂上（扒著牆、倒掛、在空中時不畫）
  if (o.shadow && o.pose !== 'climb' && o.pose !== 'ceiling') {
    cx.save()
    cx.fillStyle = 'rgba(0, 0, 0, 0.18)'
    cx.beginPath()
    cx.ellipse(0, 0, h * 0.3, h * 0.06, 0, 0, Math.PI * 2)
    cx.fill()
    cx.restore()
  }
  // 扒著牆、倒掛時腳在動才播，停著就停在第一格
  const moving = o.speed > 1 || (o.pose !== 'climb' && o.pose !== 'ceiling')
  const dt = skinClock.last ? Math.min(0.1, Math.max(0, (o.time - skinClock.last) / 1000)) : 0
  skinClock.last = o.time
  skinClock.t += dt * rate
  const t = clock !== null ? clock : moving ? skinClock.t : 0
  if (swim) {
    // 游泳型：跟綠蠵龜一樣身體順著游的方向斜（正的角度不管朝哪邊都是頭朝下，所以乘上方向），繞著身體中間轉
    cx.save()
    if (o.tilt) {
      cx.translate(0, -h * 0.5)
      cx.rotate(o.tilt * dir)
      cx.translate(0, h * 0.5)
    }
    window.SkinArt.drawAnim(cx, pack, anim, t, 0, 0, h, dir, false, seed)
    cx.restore()
    return
  }
  if (!fly) {
    window.SkinArt.drawAnim(cx, pack, anim, t, 0, 0, h, dir, false, seed)
    return
  }
  // 飛行型：跟小鳥一樣落地時壓扁一下、飛的時候往前進方向倒、翻跟斗時整圈轉（繞著身體中間）
  cx.save()
  if (o.squash > 0) cx.scale(1 + o.squash * 0.14, 1 - o.squash * 0.14)
  if (o.tilt) {
    cx.translate(0, -h * 0.45)
    cx.rotate(o.tilt)
    cx.translate(0, h * 0.45)
  }
  window.SkinArt.drawAnim(cx, pack, anim, t, 0, 0, h, dir, once, seed)
  cx.restore()
}

/**
 * 飛行型的造型包角色照小鳥的狀態（bird）挑動作：
 *   被抓著 held（沒有用 fly）、被丟出去還沒回神 fall（沒有用 fly）
 *   剛起飛 takeoff、剛降落 land（各播一次，沒有就跳過；降落比打字、睡覺優先）
 *   飛行中、停著拍翅膀 fly（播的速度跟著翅膀拍的速度，滑翔時慢下來）
 *   停著：打字 type、睡覺 sleep、走路 walk、其他 idle
 */
function skinFlyAnim(a, o) {
  const r = { anim: a.idle, rate: 1, clock: null, once: false, seed: 0 }
  const flapClock = bird.flap / (Math.PI * 2 * 4) // 每秒拍 4 下時照原本的速度播
  if (o.legs === 'dangle') {
    if (a.held) r.anim = a.held
    else Object.assign(r, { anim: a.fly, clock: flapClock })
    return r
  }
  if (bird.mode === 'fly') {
    const sinceTakeoff = bird.time - bird.takeoffAt
    if ((bird.thrownT > 0 || fainted()) && a.fall) r.anim = a.fall
    else if (a.takeoff && sinceTakeoff < window.SkinArt.duration(a.takeoff)) {
      Object.assign(r, { anim: a.takeoff, clock: sinceTakeoff, once: true, seed: bird.flights })
    } else Object.assign(r, { anim: a.fly, clock: flapClock })
    return r
  }
  // 降落的圖很短，先播完再打字、睡覺（沒在用電腦時一落地就會想睡）
  const sinceLanding = bird.time - bird.landAt
  if (a.land && sinceLanding < window.SkinArt.duration(a.land)) {
    Object.assign(r, { anim: a.land, clock: sinceLanding, once: true, seed: bird.landings })
  } else if (typingNow()) r.anim = a.type || a.idle
  else if (sleepingNow()) {
    r.anim = a.sleep || a.idle
    r.rate = a.sleep ? 1 : 0.4
  } else if (bird.act === 'flutter') Object.assign(r, { anim: a.fly, clock: flapClock })
  else if (o.legs === 'walk') {
    r.anim = a.walk
    r.rate = 0.6 + Math.min(2, o.speed / 120)
  }
  return r
}

/**
 * 游泳型的造型包角色照綠蠵龜的狀態（turtle）挑動作：
 *   被抓著 held（沒有用 swim）、掉下來 fall（沒有的話魚用 swim、其他用 idle）、跳出水面 leap
 *   打字 type、睡覺 sleep；岸上走路 walk、停著 idle；水裡、畫面上游 swim（游越快播越快）
 * 綠蠵龜那套沒有給畫法速度（renderSwimmer），所以直接看 actor.speed。
 */
function skinSwimAnim(a) {
  const r = { anim: a.idle, rate: 1 }
  const speed = actor.speed
  if (drag && drag.moved) r.anim = a.held || a.swim
  else if (turtle.mode === 'fall') r.anim = a.fall || a.held || (mascotDef().aquatic ? a.swim : a.idle)
  else if (turtle.mode === 'leap') r.anim = a.leap || a.swim
  else if (typingNow()) r.anim = a.type || a.idle
  else if (sleepingNow()) {
    r.anim = a.sleep || a.idle
    r.rate = a.sleep ? 1 : 0.4
  } else if (turtle.mode === 'land') {
    if (speed > 1) {
      r.anim = a.walk
      r.rate = 0.6 + Math.min(2, speed / 120)
    }
  } else {
    r.anim = a.swim
    r.rate = 0.6 + Math.min(1.8, speed / 100)
  }
  return r
}

// 主程序給的造型包：每個角色登記成一隻吉祥物（還沒載入好之前 mascotDef() 會先用螃蟹頂著）
if (window.crabAPI.packs) {
  window.crabAPI.packs().then((packs) => {
    window.SkinArt.setPacks(packs || [], window.crabAPI.skinSheet)
    for (const p of packs || []) for (const c of p.characters) MASCOT_DEFS[c.id] = skinMascotDef(c)
  }).catch(() => {})
}

const canvas = document.getElementById('stage')
const ctx = canvas.getContext('2d')
const label = document.getElementById('label')

const GRAVITY = 2200       // px/s²，放開後的下墜加速度
const DRAG_THRESHOLD = 4   // 游標移動超過這麼多 px 才算拖曳，否則當成單擊
const MIN_SPEED = 10       // px/s，0% 負載
const MAX_SPEED = 320      // px/s，100% 負載
const STRIDE = 26          // 走幾 px 算一個步伐週期
const LABEL_ROOM = 30      // 飛行時頭頂要留給數值氣泡的空間

// 測試用「呼叫所有生物」叫出來的客人（網址帶 ?guest=動物）：固定是那隻動物、不顯示數值標籤、不管魚卵，
// slot / slots 是一開始站在工具列的第幾等分，大家才不會疊在一起（見 main.js 的 toggleGuests）
const GUEST_PARAMS = new URLSearchParams(location.search)
const GUEST = GUEST_PARAMS.get('guest')
const GUEST_SLOT = GUEST ? (Number(GUEST_PARAMS.get('slot')) + 0.5) / Number(GUEST_PARAMS.get('slots')) : null

let config = { source: 'cpu', showLabel: true, labelCpu: true, labelGpu: true, labelTemp: true, labelMem: false, labelVram: false, labelBattery: false, labelDown: false, labelUp: false, scale: 1, mascot: GUEST || 'crab', roamScreen: false, perchWindows: true }

/** 主程序送來的設定；客人要蓋掉牠自己的那幾項。 */
function withGuest(c) {
  return GUEST ? { ...c, mascot: GUEST, showLabel: false, salmonEgg: null } : c
}
let metrics = { cpu: { load: 0, temp: null }, gpu: { load: null, temp: null }, load: 0 }

let viewW = window.innerWidth
let viewH = window.innerHeight
// 吉祥物所在的螢幕：{ id, left, right, top, bottom, ground }，座標都是視窗內座標，
// ground 是工具列上緣（腳踩的高度）。平常視窗只有一條（小鳥到處飛時是整台螢幕），拖曳時會展開成涵蓋所有螢幕。
let displays = []
let home = { id: null, left: 0, right: viewW, top: 0, bottom: viewH, ground: viewH }
let cur = home
let expanded = false       // 視窗目前是否展開成涵蓋所有螢幕
let freeLayout = false     // 視窗目前是否蓋滿整台螢幕（小鳥到處飛）
let winOrigin = { x: 0, y: 0 } // 視窗左上角的螢幕座標，換版面時用來保持吉祥物的螢幕位置
let perchesScreen = []     // 其他視窗標題列可以停的線段（螢幕座標），主程序每 200ms 更新
let windowsScreen = []     // 其他視窗的外框（螢幕座標），螃蟹沿著爬

const actor = {
  x: viewW / 2,
  lift: 0,                 // 腳底離地的高度（被拖起、下墜、小鳥飛行或停在視窗上時 > 0）
  vy: 0,                   // 螃蟹下墜速度，向下為正
  vx: 0,                   // 被丟出去的水平速度（在工具列上爬的時候用；落地後滑一段慢慢停）
  spin: 0,                 // 被丟出去時在空中翻轉的角速度（rad/s）
  tumble: 0,               // 在空中翻到的角度，落地後慢慢轉正
  dir: 1,
  speed: 0,
  phase: 0,
  bob: 0,                  // 小鳥搖頭的相位（弧度）
  running: false,          // 負載高、正在衝刺
  look: 0,                 // 爬行類臉朝哪邊：-1 左、0 正面、1 右
  lookY: 0,                // 爬牆時往上（-1）或往下（1）看
  lastY: 0,                // 上一格的腳底高度，用來判斷正在往上還是往下爬
  pause: 0,
  curl: 0,                 // 捲成球的剩餘時間（有設定 curl 的動物才有）
  ballK: 0,                // 捲成球捲到幾成（0 平常的樣子 … 1 整顆球），捲起來、打開時慢慢變
  blink: 0,
  nextBlink: 2 + Math.random() * 4,
}

/** 小鳥的行為狀態：'perch' 停在某個地方（工具列或視窗標題列）| 'fly' 飛行中。 */
const bird = {
  mode: 'perch',
  perch: { kind: 'ground' }, // { kind: 'ground' | 'window', id, wx, y, x1, x2 }
  vx: 0,
  vy: 0,
  thrownT: 0,              // 剛被丟出去、還沒回過神的剩餘時間：這段時間只照拋物線飛，不轉向
  target: null,            // { x, y, perch } 下一個要飛去的點；perch 不是 null 就是要降落
  route: 0,                // 降落前還要先繞幾個點
  flightT: 0,
  act: 'idle',
  actT: 0,
  takeoffT: 3,
  walkDir: 1,
  hopY: 0,
  hopV: 0,
  flap: 0,
  spread: 0,
  tilt: 0,
  look: 0,
  lookTarget: 0,
  lookT: 0,
  headTilt: 0,
  headTiltTarget: 0,
  peck: 0,
  stretch: 0,
  stretchSide: 1,
  fluff: 0,
  squash: 0,
  loop: -1,                // 翻跟斗的進度（弧度），-1 = 沒在翻
  tailSwing: 0,
  seed: Math.random() * 100,
  time: 0,
  // 造型包的飛行型角色播起飛、降落的圖用：最近一次起飛、降落在什麼時候（bird.time），第幾次（挑版本用）
  takeoffAt: -Infinity,
  landAt: -Infinity,
  flights: 0,
  landings: 0,
}

/**
 * 螃蟹在整個螢幕模式的狀態。螢幕四周和每個視窗的外框都當成一圈「環」，
 * 螃蟹貼著環爬（frac 是走到這圈的幾分之幾），身體朝著 n（法線）那一側。
 */
const crawl = {
  mode: 'fall',            // 'walk' 貼著環爬 | 'fall' 跳下或掉下來 | 'held' 被抓著
  loop: { kind: 'screen' },// { kind: 'screen' } 螢幕內側 | { kind: 'window', id } 某個視窗的外側
  frac: 0,
  move: 1,                 // 1 = 順時針，-1 = 逆時針
  vx: 0,
  vy: 0,
  angle: 0,                // 畫的時候的旋轉角度（平滑追著法線）
  nx: 0,                   // 目前身體朝的方向（法線），掉落或被抓著時是正上方
  ny: -1,
  mission: null,           // { id, lx }：要去哪個視窗，先爬到天花板上 lx 的位置再跳下去
  missionT: 6,             // 多久後想去別的視窗
  stayT: 0,                // 在視窗上待多久
  leaving: false,          // 待夠了，等爬到側邊或底部就跳下去
  boost: 0,                // 被戳到後暴衝的剩餘時間
  spin: 0,                 // 被丟出去時在空中翻轉的角速度（rad/s），慢慢減到 0 再翻正
  // 以下是攀爬型（黑熊）才用的
  climbLimit: 0.45,        // 這次牆最多爬到螢幕高度的幾成
  peek: false,             // 停在牆上東張西望
  seatX: null,             // 爬上視窗後要走到哪裡坐
  exitSide: null,          // 要從視窗哪一側爬下來
  sitT: 0,                 // 坐著的剩餘時間
  eatT: 0,                 // 吃東西的剩餘時間
  eatFood: null,           // 站在旁邊吃的動物（foodReach）正在吃的食物，吃的時候留在原地照常畫
  eatDir: 0,               // 站在旁邊吃的時候面向哪邊
}

const bubbles = []
let pinned = false
let hovering = false
let drag = null            // 拖曳中：{ startX, startY, dx, dy, moved }，dx/dy 是抓取點相對腳底中心的偏移
let suppressClick = false
let lastMouse = null       // 最後一次看到的游標位置；吉祥物自己移走時要靠它把滑鼠還給底下的視窗
let lastBox = null         // 上一格畫到的範圍，只清那一塊，整台螢幕大小的畫布才不會每格都全部重畫
let lastT = performance.now()
