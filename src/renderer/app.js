'use strict'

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

// 展開／收合時會先收到這個，但正確的大小與座標要等 layout；那時 applyLayout 會自己 resize
window.addEventListener('resize', () => { if (!layoutPending) resize() })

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

// ---------------------------------------------------------------- 爬行類（螃蟹、黑熊）：整個螢幕爬

const CORNER_IN = 0.75     // 螢幕內側轉角的半徑（乘上螃蟹高度），轉過去時身體才不會跑出畫面
const CORNER_OUT = 6       // 視窗外側轉角的半徑（px，乘上 scale）
const MISSION_SPEED = 110  // 要去別的視窗時至少用這個速度爬（px/s，乘上 scale），低負載才不會爬半天
const CLIMB_GAP = 25       // 攀爬型貼在牆上時，身體中心離牆多遠（px，乘上 scale）

function crawlFree() {
  return mascotDef().engine === 'crawl' && roamFree()
}

/** 其他視窗的外框（視窗座標），排除最大化和不在這台螢幕上的。 */
function windowRects() {
  const list = []
  const dw = cur.right - cur.left
  const dh = cur.ground - cur.top
  for (const w of windowsScreen) {
    const l = w.x - winOrigin.x
    const t = w.y - winOrigin.y
    if (w.w >= dw - 8 && w.h >= dh - 8) continue
    const cx = l + w.w / 2
    const cy = t + w.h / 2
    if (cx < cur.left || cx > cur.right || cy < cur.top || cy > cur.ground) continue
    list.push({
      id: w.id,
      l: Math.max(l, cur.left),
      t: Math.max(t, cur.top),
      r: Math.min(l + w.w, cur.right),
      b: Math.min(t + w.h, cur.ground),
    })
  }
  return list
}

/**
 * (x, y) 這一點是不是被比 id 這個視窗更上層的視窗蓋住了。
 * windowsScreen 依 z-order 排（最上層在前），所以只看排在它前面的。
 */
function coveredAt(id, x, y) {
  const sx = x + winOrigin.x
  const sy = y + winOrigin.y
  const pad = 2
  for (const w of windowsScreen) {
    if (w.id === id) return false
    if (sx > w.x + pad && sx < w.x + w.w - pad && sy > w.y + pad && sy < w.y + w.h - pad) return true
  }
  return false
}

/** 可以落腳的上緣：工具列上緣，加上（有開的話）其他視窗沒被蓋住的頂端。 */
function crawlTops() {
  const tops = [{ kind: 'screen', id: 'screen', y: groundY(), x1: cur.left, x2: cur.right }]
  if (!config.perchWindows) return tops
  const ids = new Set(windowRects().map((w) => w.id))
  const minY = cur.top + headroom()
  for (const p of perchesScreen) {
    if (!ids.has(p.id)) continue
    const y = p.y - winOrigin.y
    const x1 = Math.max(p.x1 - winOrigin.x, cur.left)
    const x2 = Math.min(p.x2 - winOrigin.x, cur.right)
    if (y < minY || y > groundY() - 20 || x2 - x1 < halfW() * 2 + 10) continue
    tops.push({ kind: 'window', id: p.id, y, x1, x2 })
  }
  return tops
}

/** 螃蟹貼著的那一圈：螢幕的話貼內側，視窗的話貼外側。視窗不見了回傳 null。 */
function loopShape(loop) {
  if (loop.kind === 'screen') {
    return { rect: { l: cur.left, t: cur.top, r: cur.right, b: groundY() }, rho: topH() * CORNER_IN, outside: false }
  }
  if (!config.perchWindows) return null
  const rect = windowRects().find((w) => w.id === loop.id)
  return rect ? { rect, rho: CORNER_OUT * config.scale, outside: true } : null
}

/** 圓角矩形拆成順時針的 8 段：上、右上角、右、右下角、下、左下角、左、左上角。 */
function loopSegments({ rect, rho, outside }) {
  const { l, t, r, b } = rect
  const p = Math.max(0, Math.min(rho, (r - l) / 2, (b - t) / 2))
  const segs = [
    { kind: 'line', ax: l + p, ay: t, bx: r - p, by: t, ux: 0, uy: -1 },
    { kind: 'arc', cx: r - p, cy: t + p, a0: -Math.PI / 2 },
    { kind: 'line', ax: r, ay: t + p, bx: r, by: b - p, ux: 1, uy: 0 },
    { kind: 'arc', cx: r - p, cy: b - p, a0: 0 },
    { kind: 'line', ax: r - p, ay: b, bx: l + p, by: b, ux: 0, uy: 1 },
    { kind: 'arc', cx: l + p, cy: b - p, a0: Math.PI / 2 },
    { kind: 'line', ax: l, ay: b - p, bx: l, by: t + p, ux: -1, uy: 0 },
    { kind: 'arc', cx: l + p, cy: t + p, a0: Math.PI },
  ]
  for (const s of segs) s.len = s.kind === 'line' ? Math.hypot(s.bx - s.ax, s.by - s.ay) : (Math.PI / 2) * p
  return { segs, p, outside, total: segs.reduce((a, s) => a + s.len, 0) || 1 }
}

/** 環上 frac 的位置；n 是身體朝的方向（螢幕內側朝裡、視窗外側朝外），t 是順時針的前進方向。 */
function pointOnLoop(path, frac) {
  let d = (((frac % 1) + 1) % 1) * path.total
  const last = path.segs[path.segs.length - 1]
  for (const s of path.segs) {
    if (d <= s.len || s === last) {
      const k = s.len ? Math.min(1, d / s.len) : 0
      let x
      let y
      let ux = s.ux
      let uy = s.uy
      if (s.kind === 'line') {
        x = s.ax + (s.bx - s.ax) * k
        y = s.ay + (s.by - s.ay) * k
      } else {
        const a = s.a0 + (k * Math.PI) / 2
        ux = Math.cos(a)
        uy = Math.sin(a)
        x = s.cx + ux * path.p
        y = s.cy + uy * path.p
      }
      const sign = path.outside ? 1 : -1
      return { x, y, nx: ux * sign, ny: uy * sign, tx: -uy, ty: ux }
    }
    d -= s.len
  }
  return null
}

/** 離 (x, y) 最近的直線段位置換成 frac，落地時用來貼上去。 */
function fracAt(path, x, y) {
  let best = Infinity
  let bestD = 0
  let d0 = 0
  for (const s of path.segs) {
    if (s.kind === 'line' && s.len > 0) {
      const k = clamp(((x - s.ax) * (s.bx - s.ax) + (y - s.ay) * (s.by - s.ay)) / (s.len * s.len), 0, 1)
      const dist = Math.hypot(s.ax + (s.bx - s.ax) * k - x, s.ay + (s.by - s.ay) * k - y)
      if (dist < best) {
        best = dist
        bestD = d0 + k * s.len
      }
    }
    d0 += s.len
  }
  return bestD / path.total
}

/** 畫 (0, -1) 朝上的螃蟹要轉幾度，身體才會朝著 n。 */
function angleOfNormal(nx, ny) {
  return Math.atan2(nx, -ny)
}

function approachAngle(a, target, rate) {
  const d = Math.atan2(Math.sin(target - a), Math.cos(target - a))
  return Math.abs(d) <= rate ? target : a + Math.sign(d) * rate
}

/**
 * 爬行類身體中心（視窗座標）。旋轉都繞這裡轉，從天花板放手翻正時才不會甩出畫面。
 * 攀爬型（黑熊）不跟著牆轉，貼在牆上時身體直立、離牆半個身寬，手腳伸過去扒著牆。
 */
function crawlCenter() {
  const h2 = topH() * 0.5
  if (mascotDef().climber) {
    const side = Math.abs(crawl.nx)
    const d = h2 + (CLIMB_GAP * config.scale - h2) * side
    return { x: actor.x + crawl.nx * d, y: feetY() + crawl.ny * d }
  }
  return { x: actor.x + crawl.nx * h2, y: feetY() + crawl.ny * h2 }
}

/** 攀爬型貼在牆上時，牆在身體的哪一邊（1 右、-1 左、0 不在牆上）。 */
function wallSide() {
  if (!crawlFree() || crawl.mode !== 'walk' || Math.abs(crawl.nx) < 0.7) return 0
  return crawl.nx < 0 ? 1 : -1
}

function crawlFall(vx, vy) {
  // 離開環的那一刻保持身體中心不動，之後以「轉正」的腳底位置做物理
  if (crawl.mode === 'walk') {
    const c = crawlCenter()
    actor.x = c.x
    actor.lift = groundY() - (c.y + topH() * 0.5)
  }
  crawl.nx = 0
  crawl.ny = -1
  crawl.mode = 'fall'
  crawl.vx = vx
  crawl.vy = vy
  crawl.spin = 0
  resetCrawlPlans()
}

/** 換地方（掉下去、落地）時，原本的計畫都作廢。 */
function resetCrawlPlans() {
  crawl.mission = null
  crawl.leaving = false
  crawl.seatX = null
  crawl.exitSide = null
  crawl.sitT = 0
  crawl.eatT = 0
  crawl.peek = false
}

function crawlLand(top, x) {
  const loop = top.kind === 'window' ? { kind: 'window', id: top.id } : { kind: 'screen' }
  const shape = loopShape(loop)
  if (!shape) return false
  const path = loopSegments(shape)
  const load = clamp(metrics.load || 0, 0, 100)
  const e = load / 100
  crawl.mode = 'walk'
  crawl.nx = 0
  crawl.ny = -1
  crawl.loop = loop
  crawl.frac = fracAt(path, x, top.y)
  crawl.move = Math.random() < 0.5 ? -1 : 1
  crawl.vx = 0
  crawl.vy = 0
  resetCrawlPlans()
  crawl.stayT = rand(10, 25) * (1 - 0.5 * e)
  crawl.missionT = rand(6, 16) * (1 - 0.5 * e)
  actor.pause = 0.4
  // 拖曳後放開落地：視窗縮回這台螢幕
  if (expanded) dropOnDisplay(cur.id)
  return true
}

/** 挑一個視窗去：記下要從天花板哪裡跳下去。 */
function pickCrawlMission() {
  const m = halfW() + 4
  const options = crawlTops().filter((s) => s.kind === 'window' && s.y - cur.top > topH() * 2.2)
  if (!options.length) return
  const pick = options[Math.floor(Math.random() * options.length)]
  crawl.mission = { id: pick.id, lx: rand(pick.x1 + m, pick.x2 - m) }
}

// ---------------------------------------------------------------- 攀爬型（黑熊）：不倒掛、從視窗側邊爬上去、吃食物

const REACH = 1.2          // 視窗底部離工具列多近才搆得到（乘上身高）
const WALL_CLIMB = [0.3, 0.55] // 牆最多爬到螢幕高度的幾成（每次隨機）
const FOOD_STILL_MS = 20000 // 視窗多久沒移動才放食物
const FOOD_COOLDOWN_MS = 25000 // 吃完多久之後才會再放
const FOOD_EXPIRE_MS = 120000 // 一直沒吃到就收掉

const foods = []           // { id: 視窗 id, off: 離視窗左緣多遠（px）, born }
const windowStill = new Map() // 視窗 id → { key: 位置大小, since: 從什麼時候沒再動 }
let lastAte = 0
let foodCheckT = 2

/** 環上可以走的那一段（從哪個 d 開始、多長）：螢幕是右牆 → 工具列 → 左牆，視窗是左側 → 頂端 → 右側。 */
function climberChain(path, onWindow) {
  const starts = []
  let d = 0
  for (const s of path.segs) {
    starts.push(d)
    d += s.len
  }
  const segs = onWindow ? [6, 7, 0, 1, 2] : [2, 3, 4, 5, 6]
  return { start: starts[segs[0]], len: segs.reduce((a, i) => a + path.segs[i].len, 0) }
}

function chainPos(path, chain, frac) {
  return clamp((frac * path.total - chain.start + path.total) % path.total, 0, chain.len)
}

function chainFrac(path, chain, u) {
  return ((chain.start + u) % path.total) / path.total
}

/** 站或坐在視窗頂端時，頂端上方至少要有多少空間（身高再多一點），頭才不會跑出螢幕。 */
function headroom() {
  return topH() + 10 * config.scale
}

/**
 * 黑熊爬不上這個視窗的原因，爬得上去就回傳 null。
 * 要底部貼近工具列（搆得到側邊）、頂端上方坐得下、頂端沒被別的視窗蓋住、旁邊有空間走過去。
 */
function climbIssue(r, topIds) {
  const reach = Math.round(topH() * REACH)
  const gap = Math.round(groundY() - r.b)
  const above = Math.round(r.t - cur.top)
  const m = halfW() * 2
  if (gap > reach) return `底部離工具列 ${gap}px，太高搆不到（要 ${reach}px 以內）`
  if (above < headroom()) return `頂端上方只有 ${above}px，黑熊目前 ${Math.round(topH())}px 高，坐不下（要 ${Math.round(headroom())}px 以上）`
  if (r.b - r.t <= topH() * 1.2) return `視窗太矮（${Math.round(r.b - r.t)}px）`
  if (!topIds.has(r.id)) return '頂端被其他視窗蓋住，或露出來的地方太窄'
  if (!(r.l - m > cur.left || r.r + m < cur.right)) return '左右兩邊都貼著螢幕邊緣，沒有地方走過去爬'
  if (!((sideRoom(r, -1) && sideClear(r, -1)) || (sideRoom(r, 1) && sideClear(r, 1)))) return '可以爬的那一側被其他視窗擋住了'
  return null
}

/** 底部貼近工具列、黑熊搆得到側邊的視窗。 */
function reachableWindows() {
  const topIds = new Set(crawlTops().filter((s) => s.kind === 'window').map((s) => s.id))
  return windowRects().filter((r) => !climbIssue(r, topIds))
}

/** 視窗這一側（-1 左、1 右）從底到頂有沒有被別的視窗擋住；被擋住的那一側爬不上去。 */
function sideClear(r, side) {
  const x = side < 0 ? r.l : r.r
  const bottom = Math.min(r.b, groundY()) - 6
  for (let k = 0; k <= 4; k++) {
    if (coveredAt(r.id, x, bottom + (r.t + 6 - bottom) * (k / 4))) return false
  }
  return true
}

/** 這一側旁邊有沒有空間可以走過去。 */
function sideRoom(r, side) {
  const m = halfW() + 6
  return side < 0 ? r.l - m * 2 > cur.left : r.r + m * 2 < cur.right
}

/** 走到視窗哪一側的地上，準備往上爬：挑離自己近、旁邊有空間、沒被擋住的那一側。 */
function climbSideOf(r) {
  const m = halfW() + 6
  const sides = []
  if (sideRoom(r, -1) && sideClear(r, -1)) sides.push({ side: -1, x: r.l - m })
  if (sideRoom(r, 1) && sideClear(r, 1)) sides.push({ side: 1, x: r.r + m })
  sides.sort((a, b) => Math.abs(a.x - actor.x) - Math.abs(b.x - actor.x))
  return sides[0] || null
}

/** 這一格要畫的食物位置（不是會吃東西的動物、或不在整個畫面模式就不畫）。 */
function drawableFoods() {
  if (!mascotDef().food || !crawlFree() || !config.perchWindows) return []
  // 站在旁邊吃的動物（foodReach）：吃的時候食物留在原地照常畫
  const list = crawl.eatT > 0 && crawl.eatFood ? [...foods, crawl.eatFood] : foods
  return list.map(foodPos).filter(Boolean)
}

/**
 * 要停在哪裡吃食物 p：一般走到正上方；有 foodReach 的停在旁邊，嘴巴剛好碰到食物。
 * 優先站在現在所在的那一側，那一側超出 lo..hi（這段可以走的範圍）就換另一側，兩邊都不夠就盡量靠近。
 * dir 是吃的時候面向哪邊。
 */
function eatSpot(p, lo, hi) {
  const reach = (mascotDef().foodReach || 0) * config.scale
  if (!reach) return { x: p.x, dir: 0 }
  const near = actor.x <= p.x ? -1 : 1
  let x = p.x + near * reach
  if (x < lo || x > hi) {
    const other = p.x - near * reach
    x = other >= lo && other <= hi ? other : clamp(x, lo, hi)
  }
  return { x, dir: x <= p.x ? 1 : -1 }
}

/**
 * 食物的位置（視窗座標）。食物有三種狀態：
 *   放在視窗頂端（id 是那個視窗，off 是離視窗左緣多遠，跟著視窗走）
 *   往下掉（id 是 null，sx / sy 是螢幕座標，vy 是下墜速度）
 *   落在工具列上（id 是 null、landed 是 true）
 */
function foodPos(f) {
  if (f.id === null) return { x: f.sx - winOrigin.x, y: f.sy - winOrigin.y }
  const w = windowsScreen.find((x) => x.id === f.id)
  if (!w) return { x: f.sx - winOrigin.x, y: f.sy - winOrigin.y }
  return { x: w.x - winOrigin.x + f.off, y: w.y - winOrigin.y }
}

/** 在某個視窗頂端放一顆食物。 */
function placeFood(id, x) {
  const w = windowsScreen.find((v) => v.id === id)
  if (!w) return
  const p = { x, y: w.y - winOrigin.y }
  foods.push({ id, off: x - (w.x - winOrigin.x), sx: p.x + winOrigin.x, sy: p.y + winOrigin.y, vy: 0, landed: false, born: performance.now() })
}

/** 食物所在的視窗還在不在（關掉、縮小、最大化、移到別的螢幕都算不在）。 */
function foodWindowGone(f) {
  return f.id !== null && !windowRects().some((r) => r.id === f.id)
}

/** 食物離開視窗，從現在的位置往下掉。 */
function dropFood(f) {
  f.id = null
  f.vy = 0
  f.landed = false
}

/** 記下每個視窗從什麼時候開始沒再移動；視窗不見了，它上面的食物就掉下來（被蓋住的在 stepFoods 處理）。 */
function trackWindowStillness() {
  const now = performance.now()
  const seen = new Set()
  for (const w of windowsScreen) {
    const key = `${w.x},${w.y},${w.w},${w.h}`
    const prev = windowStill.get(w.id)
    if (!prev || prev.key !== key) windowStill.set(w.id, { key, since: now })
    seen.add(w.id)
  }
  for (const id of windowStill.keys()) if (!seen.has(id)) windowStill.delete(id)
  for (const f of foods) if (foodWindowGone(f)) dropFood(f)
}

/** 食物往下掉：碰到的第一個上緣（其他視窗頂端或工具列）就停在那裡。 */
function stepFoods(dt) {
  for (const f of foods) {
    if (f.id !== null) {
      const at = foodPos(f)
      // 視窗不見了，或食物那個位置被別的視窗蓋住了：掉下去
      if (foodWindowGone(f) || coveredAt(f.id, at.x, at.y)) {
        dropFood(f)
      } else {
        // 跟著視窗走，順便記下螢幕座標，視窗突然不見時才知道從哪裡開始掉
        const p = foodPos(f)
        f.sx = p.x + winOrigin.x
        f.sy = p.y + winOrigin.y
        continue
      }
    }
    if (f.landed) {
      f.sy = groundY() + winOrigin.y // 工具列高度可能變了
      continue
    }
    const x = clamp(f.sx - winOrigin.x, cur.left + 20, cur.right - 20)
    const y0 = f.sy - winOrigin.y
    f.vy += GRAVITY * dt
    const y1 = y0 + f.vy * dt
    let hit = null
    for (const s of crawlTops()) {
      if (y0 <= s.y + 0.5 && y1 >= s.y && x >= s.x1 && x <= s.x2 && (!hit || s.y < hit.y)) hit = s
    }
    if (!hit && y1 >= groundY()) hit = crawlTops()[0]
    f.sx = x + winOrigin.x
    if (!hit) {
      f.sy = y1 + winOrigin.y
    } else if (hit.kind === 'window') {
      const w = windowsScreen.find((v) => v.id === hit.id)
      f.id = hit.id
      f.off = x - (w.x - winOrigin.x)
      f.sy = hit.y + winOrigin.y
    } else {
      f.landed = true
      f.sy = groundY() + winOrigin.y
    }
  }
}

/** 有視窗一段時間沒被移動，就在它頂端偷偷放一顆食物（一次只放一顆）。 */
function updateFood(dt) {
  const now = performance.now()
  for (let i = foods.length - 1; i >= 0; i--) if (now - foods[i].born > FOOD_EXPIRE_MS) foods.splice(i, 1)
  stepFoods(dt)
  foodCheckT -= dt
  if (foodCheckT > 0) return
  foodCheckT = 2
  const def = mascotDef()
  if (!def.food || !crawlFree() || !config.perchWindows || foods.length || now - lastAte < FOOD_COOLDOWN_MS) return
  const m = halfW() + 10
  const candidates = reachableWindows().filter((r) => {
    const still = windowStill.get(r.id)
    return still && now - still.since >= FOOD_STILL_MS
  })
  if (!candidates.length) return
  const r = candidates[Math.floor(Math.random() * candidates.length)]
  const top = crawlTops().find((s) => s.kind === 'window' && s.id === r.id && s.x2 - s.x1 > m * 2)
  if (top) placeFood(r.id, rand(top.x1 + m, top.x2 - m))
}

/**
 * 走到食物旁邊：拿起來坐著吃（有 foodReach 的是站在旁邊吃，食物留在原地，dir 是面向哪邊）。
 * 拿到就開始算冷卻，吃到一半不會又冒出一顆。
 */
function startEating(food, dir = 0) {
  foods.splice(foods.indexOf(food), 1)
  crawl.eatFood = mascotDef().foodReach ? food : null
  crawl.eatDir = dir
  lastAte = performance.now()
  crawl.eatT = 4
  crawl.sitT = 0
  actor.speed = 0 // 馬上停下來坐著吃，不要等慢慢減速
}

/** 黑熊在環上的一步：沿著可以走的那一段走，依目標決定方向。 */
function stepClimber(dt, e, path, onWindow) {
  const scale = config.scale
  const m = halfW() + 4
  const chain = climberChain(path, onWindow)
  let u = chainPos(path, chain, crawl.frac)
  const rect = onWindow ? loopShape(crawl.loop).rect : null

  let speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.pow(e, 1.2)) * speedFactor()
  if (crawl.boost > 0) {
    crawl.boost -= dt
    speed = Math.max(speed, 200)
  }
  let goal = null // 這一段上的目標位置（u）
  crawl.peek = false

  if (onWindow) {
    const food = foods.find((f) => f.id === crawl.loop.id)
    if (crawl.eatT > 0) {
      // 坐著抱著食物吃
      crawl.eatT -= dt
      speed = 0
      if (crawl.eatT <= 0) crawl.sitT = rand(5, 10)
    } else if (food && !crawl.leaving) {
      crawl.sitT = 0 // 站起來走過去，不是坐著滑過去
      const p = foodPos(food)
      if (p) {
        const spot = eatSpot(p, rect.l + m, rect.r - m)
        goal = chainPos(path, chain, fracAt(path, spot.x, p.y))
        speed = Math.max(speed, MISSION_SPEED * scale * 0.7)
        if (Math.abs(goal - u) < 3) {
          startEating(food, spot.dir)
          goal = null
        }
      }
    } else if (crawl.sitT > 0) {
      crawl.sitT -= dt
      speed = 0
      if (crawl.sitT <= 0) crawl.leaving = true
    } else if (!crawl.leaving) {
      // 剛爬上來：走到頂端某個地方坐下來
      if (crawl.seatX === null) crawl.seatX = rand(rect.l + m, rect.r - m)
      goal = chainPos(path, chain, fracAt(path, crawl.seatX, rect.t))
      speed = Math.max(speed, MISSION_SPEED * scale * 0.6) // 有目的地時不要慢吞吞
      if (Math.abs(goal - u) < 3) {
        crawl.sitT = rand(6, 14) * (1 - 0.5 * e)
        actor.speed = 0 // 走到了就馬上坐下
        goal = null
      }
    }
    // 食物在別的地方（工具列上或別的視窗）：不坐了，下去找
    if (!food && foods.length && crawl.eatT <= 0 && !crawl.leaving) {
      crawl.leaving = true
      crawl.sitT = 0
    }
    if (crawl.leaving) {
      // 待夠了：從比較近、旁邊又有空間的那一側爬下來（貼著螢幕邊的那一側下去會跑出畫面）
      if (crawl.exitSide === null) {
        // 被擋住的那一側爬下去會被判定蓋住而直接掉下來，所以也要避開
        const leftOk = sideRoom(rect, -1) && sideClear(rect, -1)
        const rightOk = sideRoom(rect, 1) && sideClear(rect, 1)
        const nearLeft = u < chain.len / 2
        const left = leftOk === rightOk ? nearLeft : leftOk
        crawl.exitSide = left ? 0 : chain.len
      }
      goal = crawl.exitSide
      speed = Math.max(speed, MISSION_SPEED * scale * 0.6)
      if (Math.abs(goal - u) < 3) {
        climbDown(rect, goal === 0 ? -1 : 1)
        return
      }
    }
  } else {
    const limitY = cur.top + (groundY() - cur.top) * (1 - crawl.climbLimit)
    // 牆只爬到一半：換算成這一段上的範圍
    const pR = pointOnLoop(path, chainFrac(path, chain, 0))
    const uMin = clamp(limitY - pR.y, 0, chain.len)
    const uMax = chain.len - uMin
    const food = foods[0]
    let busy = false
    if (crawl.eatT > 0) {
      // 在工具列上坐著吃（食物從視窗掉下來的時候）
      busy = true
      crawl.eatT -= dt
      speed = 0
      if (crawl.eatT <= 0) crawl.sitT = rand(3, 6)
    } else if (crawl.sitT > 0) {
      busy = true
      crawl.sitT -= dt
      speed = 0
    } else if (food && food.id === null && food.landed) {
      // 食物掉在工具列上：直接走過去吃
      crawl.mission = null
      busy = true
      const p = foodPos(food)
      const spot = eatSpot(p, cur.left + m, cur.right - m)
      goal = chainPos(path, chain, fracAt(path, spot.x, groundY()))
      speed = Math.max(speed, MISSION_SPEED * scale * 0.7)
      if (Math.abs(goal - u) < 3) {
        startEating(food, spot.dir)
        goal = null
      }
    } else if (food && food.id === null) {
      busy = true // 食物還在往下掉，等它落地
      speed = 0
    } else if (!crawl.mission && food) {
      const r = reachableWindows().find((w) => w.id === food.id)
      const side = r && climbSideOf(r)
      if (side) crawl.mission = { id: r.id, side: side.side, x: side.x }
    }
    if (crawl.mission && !busy) {
      const r = reachableWindows().find((w) => w.id === crawl.mission.id)
      if (!r) {
        crawl.mission = null
      } else {
        crawl.mission.x = crawl.mission.side < 0 ? r.l - m : r.r + m
        goal = chainPos(path, chain, fracAt(path, crawl.mission.x, groundY()))
        speed = Math.max(speed, MISSION_SPEED * scale)
        if (Math.abs(goal - u) < 3) {
          climbUp(r, crawl.mission.side)
          return
        }
      }
    }
    if (goal === null && !busy) {
      // 沒事做：走走停停，走到牆上就往上爬，爬到一半停下來東張西望再爬下來
      if (actor.pause > 0) {
        actor.pause -= dt
        speed = 0
        crawl.peek = crawlPose() === 'climb'
      } else {
        const idleChance = e < 0.25 ? 0.09 : e < 0.55 ? 0.02 : 0
        if (idleChance > 0 && Math.random() < idleChance * dt * 10) actor.pause = 0.6 + Math.random() * 2.2
        if (Math.random() < 0.06 * dt) crawl.move *= -1
      }
      if ((u <= uMin + 0.5 && crawl.move < 0) || (u >= uMax - 0.5 && crawl.move > 0)) {
        crawl.move *= -1
        actor.pause = rand(1.5, 3)
        crawl.climbLimit = rand(WALL_CLIMB[0], WALL_CLIMB[1])
      }
      if (config.perchWindows) {
        crawl.missionT -= dt
        if (crawl.missionT <= 0) {
          crawl.missionT = rand(8, 18) * (1 - 0.5 * e)
          const options = reachableWindows()
          const r = options[Math.floor(Math.random() * options.length)]
          const side = r && climbSideOf(r)
          if (side) crawl.mission = { id: r.id, side: side.side, x: side.x }
        }
      }
    }
    crawl.wallRange = [uMin, uMax]
  }

  if (rolling()) {
    // 連點後捲成球滾走（彩蛋）：不管原本要去哪；滾到牆邊就彈回來，不會滾上牆
    goal = null
    speed = actor.speed = ROLL_SPEED * scale
    const onWall = Math.abs(crawl.nx) > 0.5
    if (onWall && !egg.rollBounced) crawl.move *= -1
    egg.rollBounced = onWall
  } else if (curled() || fainted()) {
    // 捲成球、累倒：原地不動，位置還是照常對齊（視窗被拖動時跟著走）
    goal = null
    speed = actor.speed = 0
  } else if (egg.dizzy > 0 && goal === null) {
    // 頭暈：爬得慢、一直搞錯方向
    speed = Math.min(speed, 40 * scale)
    if (Math.random() < 1.2 * dt) crawl.move *= -1
  }
  if (goal !== null) {
    crawl.move = goal >= u ? 1 : -1
    speed = Math.min(speed, Math.abs(goal - u) / dt)
  }
  actor.speed += (speed - actor.speed) * Math.min(1, dt * 4)
  const step = actor.speed * dt
  let next = clamp(u + crawl.move * step, 0, chain.len)
  // 在螢幕上不爬過牆的一半（原本就在範圍外的話，只能往範圍裡走）
  if (!onWindow) next = clamp(next, Math.min(crawl.wallRange[0], u), Math.max(crawl.wallRange[1], u))
  u = next
  crawl.frac = chainFrac(path, chain, u)
  placeOnLoop(path, dt, step)
  if (crawl.eatT > 0 && crawl.eatDir) actor.dir = crawl.eatDir // 站在旁邊吃的時候面向食物
}

/** 依 crawl.frac 擺好位置、法線、角度與腳步（螃蟹和黑熊共用）。 */
function placeOnLoop(path, dt, step) {
  const pt = pointOnLoop(path, crawl.frac)
  actor.x = pt.x
  actor.lift = groundY() - pt.y
  crawl.nx = pt.nx
  crawl.ny = pt.ny
  // 攀爬型一直保持直立（在牆上是扒著牆，不是轉過去站在牆上）
  const target = mascotDef().climber ? 0 : angleOfNormal(pt.nx, pt.ny)
  crawl.angle = approachAngle(crawl.angle, target, dt * 10)
  // 前進方向投影到牠自己的左右，決定腳往哪邊擺、臉朝哪邊
  const along = (pt.tx * Math.cos(target) + pt.ty * Math.sin(target)) * crawl.move
  actor.dir = along >= 0 ? 1 : -1
  actor.phase += (step / (strideOf() * config.scale)) * Math.PI * 2 + dt * 1.1
  return pt
}

/** 從地上換到視窗的側邊，準備往上爬。 */
function climbUp(r, side) {
  const loop = { kind: 'window', id: r.id }
  const shape = loopShape(loop)
  if (!shape) return
  const path = loopSegments(shape)
  crawl.loop = loop
  crawl.frac = fracAt(path, side < 0 ? r.l : r.r, Math.min(r.b, groundY()) - 12)
  crawl.mission = null
  crawl.leaving = false
  crawl.seatX = null
  crawl.exitSide = null
  crawl.sitT = 0
  crawl.eatT = 0
  actor.pause = 0
  placeOnLoop(path, 0, 0) // 這一格就擺到新位置，不然會閃一下舊的
}

/** 從視窗側邊爬下來：搆得到地面就直接走回工具列上，太高就跳下去。 */
function climbDown(r, side) {
  const m = halfW() + 6
  crawl.leaving = false
  crawl.seatX = null
  crawl.exitSide = null
  if (groundY() - r.b <= topH() * REACH) {
    const shape = loopShape({ kind: 'screen' })
    const path = loopSegments(shape)
    crawl.loop = { kind: 'screen' }
    crawl.frac = fracAt(path, side < 0 ? r.l - m : r.r + m, groundY())
    crawl.move = side
    crawl.missionT = rand(8, 18)
    actor.pause = 0.5
    placeOnLoop(path, 0, 0)
  } else {
    crawlFall(side * 90, 0)
  }
}

function stepCrawlFree(dt, load) {
  const scale = config.scale
  const e = load / 100

  if (drag && drag.moved) {
    // 被抓著：轉正、腳亂蹬
    crawl.mode = 'held'
    crawl.mission = null
    crawl.angle = approachAngle(crawl.angle, 0, dt * 10)
    actor.speed = 0
    actor.phase += dt * 16
    return
  }

  if (crawl.mode !== 'walk') {
    stepCrawlFall(dt)
    return
  }

  const shape = loopShape(crawl.loop)
  if (!shape) {
    // 爬著的視窗關掉、縮小或最大化了：掉下去
    crawlFall(0, 0)
    return
  }
  const path = loopSegments(shape)
  const onWindow = crawl.loop.kind === 'window'

  // 爬著的地方被別的視窗蓋住了（例如使用者把另一個視窗拉到前面）：掉下去
  if (onWindow && coveredAt(crawl.loop.id, actor.x, feetY())) {
    crawlFall(crawl.nx * 60, 0)
    return
  }

  if (stayPut()) {
    // 打字、睡覺中：停在原地，位置照常對齊（視窗被拖動時跟著走）
    actor.speed = 0
    placeOnLoop(path, dt, 0)
    return
  }

  if (mascotDef().climber) {
    stepClimber(dt, e, path, onWindow)
    return
  }

  // 速度跟工具列模式一樣：負載越高越快；有目的地時不會慢吞吞
  let speed = (MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.pow(e, 1.2)) * speedFactor()
  if (crawl.boost > 0) {
    crawl.boost -= dt
    speed = Math.max(speed, 260)
  }

  if (crawl.mission) {
    const target = crawlTops().find((s) => s.id === crawl.mission.id && crawl.mission.lx >= s.x1 && crawl.mission.lx <= s.x2)
    if (!target || onWindow) {
      crawl.mission = null
    } else {
      speed = Math.max(speed, MISSION_SPEED * scale)
      const goal = fracAt(path, crawl.mission.lx, cur.top)
      const delta = ((goal - crawl.frac + 1.5) % 1) - 0.5
      crawl.move = delta >= 0 ? 1 : -1
      const remain = Math.abs(delta) * path.total
      if (remain < 3) {
        // 爬到視窗正上方的天花板了：放手跳下去
        crawlFall(0, 0)
        return
      }
      speed = Math.min(speed, remain / dt)
    }
  }

  // 低負載時走走停停、偶爾自己轉向；有目的地時不停
  if (!crawl.mission && actor.pause > 0) {
    actor.pause -= dt
    speed = 0
  } else if (!crawl.mission) {
    const idleChance = e < 0.25 ? 0.09 : e < 0.55 ? 0.02 : 0
    if (idleChance > 0 && Math.random() < idleChance * dt * 10) actor.pause = 0.6 + Math.random() * 2.2
    if (Math.random() < 0.08 * dt) crawl.move *= -1
  }
  if (curled() || fainted()) speed = actor.speed = 0
  if (egg.dizzy > 0) {
    // 頭暈：爬得慢、一直搞錯方向
    speed = Math.min(speed, 40 * scale)
    if (!crawl.mission && Math.random() < 1.2 * dt) crawl.move *= -1
  }
  actor.speed += (speed - actor.speed) * Math.min(1, dt * 4)

  const step = actor.speed * dt
  crawl.frac = (crawl.frac + (crawl.move * step) / path.total + 1) % 1
  const pt = pointOnLoop(path, crawl.frac)
  actor.x = pt.x
  actor.lift = groundY() - pt.y
  crawl.nx = pt.nx
  crawl.ny = pt.ny

  const target = angleOfNormal(pt.nx, pt.ny)
  crawl.angle = approachAngle(crawl.angle, target, dt * 10)
  // 螃蟹橫著走：前進方向投影到牠自己的左右，決定腳往哪邊擺
  const along = (pt.tx * Math.cos(target) + pt.ty * Math.sin(target)) * crawl.move
  actor.dir = along >= 0 ? 1 : -1
  actor.phase += (step / (strideOf() * scale)) * Math.PI * 2 + dt * 1.1

  if (onWindow) {
    crawl.stayT -= dt
    if (crawl.stayT <= 0) crawl.leaving = true
    // 待夠了，爬到側邊或底部時往外跳下去
    if (crawl.leaving && (Math.abs(pt.nx) > 0.9 || pt.ny > 0.9)) {
      crawlFall(pt.nx * 200 + pt.tx * crawl.move * 60, pt.ny * 120 - 120)
    }
  } else if (!crawl.mission && config.perchWindows) {
    crawl.missionT -= dt
    if (crawl.missionT <= 0) {
      crawl.missionT = rand(6, 16) * (1 - 0.5 * e)
      pickCrawlMission()
    }
  }
}

function stepCrawlFall(dt) {
  const m = halfW() + 4
  const x0 = actor.x
  const y0 = feetY()
  crawl.vy += GRAVITY * dt
  let x = x0 + crawl.vx * dt
  let y = y0 + crawl.vy * dt
  if (x < cur.left + m) { x = cur.left + m; crawl.vx = Math.abs(crawl.vx) * 0.4 }
  if (x > cur.right - m) { x = cur.right - m; crawl.vx = -Math.abs(crawl.vx) * 0.4 }
  if (y < cur.top + topH()) { y = cur.top + topH(); crawl.vy = Math.max(0, crawl.vy) }
  if (Math.abs(crawl.spin) > 1.5) {
    // 被丟出去：在空中翻滾，越轉越慢
    crawl.angle += crawl.spin * dt
    crawl.spin = approach(crawl.spin, 0, dt * 5)
  } else {
    crawl.spin = 0
    crawl.angle = approachAngle(crawl.angle, 0, dt * 9) // 在空中翻正
  }
  actor.speed = 0
  actor.phase += dt * 16

  // 往下掉時，碰到的第一個上緣就落在那裡
  if (crawl.vy >= 0) {
    let hit = null
    for (const s of crawlTops()) {
      if (y0 <= s.y + 0.5 && y >= s.y && x >= s.x1 && x <= s.x2 && (!hit || s.y < hit.y)) hit = s
    }
    if (!hit && y >= groundY()) hit = crawlTops()[0]
    if (hit) {
      actor.x = x
      actor.lift = groundY() - hit.y
      if (crawlLand(hit, x)) return
    }
  }
  actor.x = x
  actor.lift = groundY() - Math.min(y, groundY())
}

function updateBlink(dt) {
  actor.nextBlink -= dt
  if (actor.nextBlink <= 0) {
    actor.blink = Math.min(1, actor.blink + dt * 12)
    if (actor.blink >= 1) actor.nextBlink = 2 + Math.random() * 5
  } else if (actor.blink > 0) {
    actor.blink = Math.max(0, actor.blink - dt * 10)
  }
}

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
  if (config.labelVram && gpu.vramTotal) parts.push(`VRAM ${F.usedOfTotal(gpu.vramUsed, gpu.vramTotal)}`)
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
