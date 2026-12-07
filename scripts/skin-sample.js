'use strict'
/**
 * 產生一個「替代圖測試包」：圖都是這支程式用簡單的形狀畫的（色塊、圓、菱形），尺寸照 docs/skins.md
 * 一般遊戲 sprite 的大小（小怪約 50 px、頭目約 100 px、角色約 64×80、圖示 32 px）。
 * 用來在還沒有真的圖的時候測造型包的讀取和顯示，也可以當成寫 pack.json 的範例。
 *
 * 刻意涵蓋各種情況（docs/skins.md「替代圖測試包涵蓋什麼」）：
 *   - 面向左邊、腳底下有空白的圖（faceLeft、anchorY，很多遊戲素材是這樣）、用 frames 列格子、每格不一樣長（delays）
 *   - 有攻擊動作的怪物、只有站著動作的怪物（其他動作用程式的效果代替）
 *   - 走路型（會爬牆、會跑）、飛行型、游泳型的角色；沒有攻擊、被打動作的角色
 *   - 第二張地圖：借水域、沒給顏色、材料和飾品沒給圖示、一半收藏品沒給圖示、角色的裝備沒給圖示
 *   - 背景圖：第一張地圖有預設背景，第 3 層換別張、用 crop 框一塊，第 4 層同一張不框；第二張地圖沒有背景（照顏色畫）
 *
 * 用法：node scripts/skin-sample.js [輸出資料夾]（預設 .tmp/skins/sample）
 * 不需要安裝任何套件：PNG 用 Node 內建的 zlib 自己編碼。
 */
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const out = path.resolve(process.argv[2] || path.join(__dirname, '..', '.tmp', 'skins', 'sample'))

// 每張圖放哪一類資料夾（docs/skins.md「圖片的資料夾」）：角色、怪物、道具（裝備、收藏品、材料的圖示）
const FOLDER = {
  swordsman: 'characters', archer: 'characters', bird: 'characters', fish: 'characters',
  mobs1: 'monsters', mobs2: 'monsters', mobs3: 'monsters', mobs4: 'monsters', mobs5: 'monsters', bosses: 'monsters', slimeleft: 'monsters',
  icons: 'items',
}
const img = (name) => `images/${FOLDER[name]}/${name}.png`

// ---------------------------------------------------------------- PNG

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function encodePng(img) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(img.w, 0)
  ihdr.writeUInt32BE(img.h, 4)
  ihdr[8] = 8 // 8 bit
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc((img.w * 4 + 1) * img.h)
  for (let y = 0; y < img.h; y++) img.px.copy(raw, y * (img.w * 4 + 1) + 1, y * img.w * 4, (y + 1) * img.w * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------- 畫圖（RGBA，左上角是原點）

function image(w, h) {
  return { w, h, px: Buffer.alloc(w * h * 4) }
}
function hex(c, a = 255) {
  const n = parseInt(c.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a]
}
function dot(img, x, y, [r, g, b, a]) {
  x = Math.round(x)
  y = Math.round(y)
  if (x < 0 || y < 0 || x >= img.w || y >= img.h || !a) return
  // 畫 sheet 的時候只畫在這一格裡面，不要畫到旁邊的格子
  const k0 = img.clip
  if (k0 && (x < k0.x0 || y < k0.y0 || x >= k0.x1 || y >= k0.y1)) return
  const i = (y * img.w + x) * 4
  // 疊上去（簡單的 alpha 混合）
  const k = a / 255
  img.px[i] = img.px[i] * (1 - k) + r * k
  img.px[i + 1] = img.px[i + 1] * (1 - k) + g * k
  img.px[i + 2] = img.px[i + 2] * (1 - k) + b * k
  img.px[i + 3] = Math.max(img.px[i + 3], a)
}
function ellipse(img, cx, cy, rx, ry, color) {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x + 0.5 - cx) / rx
      const dy = (y + 0.5 - cy) / ry
      if (dx * dx + dy * dy <= 1) dot(img, x, y, color)
    }
  }
}
function rect(img, x0, y0, w, h, color) {
  for (let y = Math.round(y0); y < y0 + h; y++) for (let x = Math.round(x0); x < x0 + w; x++) dot(img, x, y, color)
}
function diamond(img, cx, cy, r, color) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.abs(x + 0.5 - cx) + Math.abs(y + 0.5 - cy) <= r) dot(img, x, y, color)
  }
}
function line(img, x0, y0, x1, y1, width, color) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0))
  for (let i = 0; i <= n; i++) ellipse(img, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, width / 2, width / 2, color)
}

/** 一張 sheet：cols × rows 格，每格 fw × fh；draw(img, 第幾格, 格子左上角 x, y) */
function sheet(fw, fh, cols, rows, draw) {
  const img = image(fw * cols, fh * rows)
  for (let i = 0; i < cols * rows; i++) {
    const x = (i % cols) * fw
    const y = Math.floor(i / cols) * fh
    img.clip = { x0: x, y0: y, x1: x + fw, y1: y + fh }
    draw(img, i, x, y)
  }
  img.clip = null
  return img
}

const INK = hex('#2b2233')
const WHITE = hex('#ffffff')

// ---------------------------------------------------------------- 角色（64 × 80，腳底在格子下緣）

// 動作：idle 0–1、walk 2–5、attack 6–8、hit 9、sleep 10–11、climb 12–13
function drawHero(body, weapon) {
  return (img, i, ox, oy) => {
    if (i > 13) return
    const cx = ox + 32
    const foot = oy + 78
    const bob = i <= 1 ? i : i >= 2 && i <= 5 ? [0, 2, 0, 2][i - 2] : 0
    const sleeping = i === 10 || i === 11
    const climbing = i === 12 || i === 13
    // 腳
    const step = i >= 2 && i <= 5 ? [-5, 0, 5, 0][i - 2] : 0
    if (!sleeping) {
      rect(img, cx - 10 + step, foot - 14, 7, 14, INK)
      rect(img, cx + 3 - step, foot - 14, 7, 14, INK)
    }
    // 身體、頭
    const by = sleeping ? foot - 14 : foot - 30 + bob
    ellipse(img, cx, by, 16, sleeping ? 11 : 16, hex(body))
    const hx = sleeping ? cx + 14 : cx + (i === 9 ? -3 : 0)
    const hy = sleeping ? foot - 22 : by - 26
    ellipse(img, hx, hy, 14, 14, hex('#ffe2c4'))
    // 眼睛（朝右）；睡覺、被打是一條線
    if (sleeping || i === 9) rect(img, hx + 3, hy - 1, 8, 2, INK)
    else {
      ellipse(img, hx + 5, hy - 1, 2, 3, INK)
      ellipse(img, hx + 10, hy - 1, 2, 3, INK)
    }
    if (sleeping) {
      rect(img, hx + 10, hy - 18 - (i - 10) * 3, 6, 2, INK)
      rect(img, hx + 14, hy - 22 - (i - 10) * 3, 2, 4, INK)
    }
    // 武器：攻擊時往前揮
    if (!sleeping) {
      const ang = i >= 6 && i <= 8 ? [-1.2, 0, 0.9][i - 6] : climbing ? -1.5 : -0.6
      const wx = cx + 14
      const wy = by - 2
      line(img, wx, wy, wx + Math.cos(ang) * 24, wy + Math.sin(ang) * 24, 4, hex(weapon))
    }
    // 爬牆：兩隻手往上
    if (climbing) {
      line(img, cx - 8, by - 8, cx - 12, by - 26 - (i - 12) * 4, 4, hex(body))
      line(img, cx + 8, by - 8, cx + 12, by - 22 + (i - 12) * 4, 4, hex(body))
    }
  }
}

// ---------------------------------------------------------------- 怪物（一般 56 × 48、頭目 112 × 96）

// 一隻 8 格：idle 0–1、walk 2–3、hit 4、die 5–7
function drawBlob(color, shape) {
  return (img, i, ox, oy, fw, fh) => {
    const local = i % 8
    const cx = ox + fw / 2
    const foot = oy + fh - 2
    const squash = [0, 0.08, 0.12, -0.05, -0.1, 0.25, 0.5, 0.75][local]
    const fade = local >= 5 ? 255 - (local - 4) * 60 : 255
    const rx = fw * 0.4 * (1 + squash * 0.6)
    const ry = fh * 0.4 * (1 - squash)
    const c = hex(color, fade)
    if (shape === 'blob') ellipse(img, cx, foot - ry, rx, ry, c)
    else if (shape === 'cap') {
      rect(img, cx - rx * 0.35, foot - ry, rx * 0.7, ry, hex('#f6ecd8', fade))
      ellipse(img, cx, foot - ry * 1.2, rx, ry * 0.75, c)
    } else {
      diamond(img, cx, foot - ry, Math.min(rx, ry) * 1.1, c)
    }
    // 眼睛朝右（造型包的預設方向）；被打、倒下是叉叉
    const ey = foot - ry * (shape === 'cap' ? 0.8 : 1.1)
    const ex = cx + rx * 0.25
    const r = Math.max(2, fw * 0.035)
    if (local === 4 || local >= 5) {
      line(img, ex - r, ey - r, ex + r, ey + r, 2, hex('#2b2233', fade))
      line(img, ex - r, ey + r, ex + r, ey - r, 2, hex('#2b2233', fade))
    } else {
      ellipse(img, ex, ey, r, r * 1.3, hex('#2b2233', fade))
      ellipse(img, ex + r * 3, ey, r, r * 1.3, hex('#2b2233', fade))
    }
  }
}

// ---------------------------------------------------------------- 面向左邊、腳底下有 6 px 空白的怪物（64 × 60）

// 動作：idle 0–2、walk 3–4、attack 5–7、hit 8、die 9–11（圖面向左，跟很多遊戲素材一樣）
function drawSlimeLeft(img, i, ox, oy) {
  if (i > 11) return
  const fw = 64
  const foot = oy + 60 - 6 // 下面 6 px 是空白（anchorY: 6）
  const cx = ox + fw / 2
  const squash = [0, 0.06, 0.1, 0.12, -0.05, -0.12, 0.05, 0.1, -0.1, 0.25, 0.5, 0.75][i]
  const lunge = [0, 0, 0, 0, 0, -4, -12, -6, 6, 0, 0, 0][i] // 攻擊往左撲
  const fade = i >= 9 ? 255 - (i - 8) * 60 : 255
  const rx = 24 * (1 + squash * 0.5)
  const ry = 20 * (1 - squash)
  const c = hex('#3fbf9f', fade)
  ellipse(img, cx + lunge, foot - ry, rx, ry, c)
  ellipse(img, cx + lunge + 6, foot - ry * 1.4, 7, 5, hex('#ffffff', Math.round(fade * 0.5)))
  // 眼睛在左邊（面向左）
  const ex = cx + lunge - rx * 0.35
  const ey = foot - ry * 1.15
  if (i === 8 || i >= 9) {
    line(img, ex - 3, ey - 3, ex + 3, ey + 3, 2, hex('#2b2233', fade))
    line(img, ex - 9, ey - 3, ex - 3, ey + 3, 2, hex('#2b2233', fade))
  } else {
    ellipse(img, ex, ey, 2.5, 3.5, hex('#2b2233', fade))
    ellipse(img, ex - 7, ey, 2.5, 3.5, hex('#2b2233', fade))
  }
  // 攻擊：張開嘴
  if (i >= 5 && i <= 7) ellipse(img, cx + lunge - rx * 0.6, foot - ry * 0.6, 5, 4, hex('#a03050'))
}

// ---------------------------------------------------------------- 小鳥（64 × 64，面向左，腳底下有 4 px 空白）

// 動作：idle 0–1、walk 2–3、fly 4–7、attack 8–9、hit 10、takeoff 11–12、land 13–14
// 起飛、降落的格子：身體多高、翅膀拍到哪、腳是蹲著（crouch）還是伸直垂在身體下面（dangle）
const BIRD_SPECIAL = {
  11: { by: 15, flap: -14, legs: 'crouch' }, // 起飛：蹲下、翅膀舉起來
  12: { by: 26, flap: 8, legs: 'dangle' },   // 起飛：往上跳、翅膀往下拍
  13: { by: 24, flap: -16, legs: 'dangle' }, // 降落：腳伸出去、翅膀張開煞車
  14: { by: 16, flap: -6, legs: 'crouch' },  // 降落：蹲一下站穩
}
function drawBirdLeft(img, i, ox, oy) {
  if (i > 14) return
  const foot = oy + 64 - 4
  const cx = ox + 32
  const flying = i >= 4 && i <= 7
  const sp = BIRD_SPECIAL[i]
  const by = sp ? foot - sp.by : flying ? foot - 30 : foot - 18 - (i === 1 || i === 3 ? 1 : 0)
  const body = hex('#f2b631')
  if (sp && sp.legs === 'crouch') {
    line(img, cx - 2, foot - 4, cx - 4, foot, 2, INK)
    line(img, cx + 4, foot - 4, cx + 6, foot, 2, INK)
  } else if (sp) {
    line(img, cx - 2, by + 10, cx - 3, by + 18, 2, INK)
    line(img, cx + 4, by + 10, cx + 5, by + 18, 2, INK)
  } else if (!flying) {
    line(img, cx - 2 + (i === 2 ? -3 : i === 3 ? 3 : 0), foot - 8, cx - 2, foot, 2, INK)
    line(img, cx + 4, foot - 8, cx + 4 + (i === 2 ? 3 : i === 3 ? -3 : 0), foot, 2, INK)
  }
  ellipse(img, cx, by, 16, 12, body)
  ellipse(img, cx - 12, by - 12, 10, 10, body) // 頭在左邊
  ellipse(img, cx - 15, by - 13, 2, 2.5, INK)
  // 嘴巴朝左；攻擊時往前啄
  const peck = i === 8 ? 4 : i === 9 ? 10 : 0
  for (let k = 0; k < 6; k++) line(img, cx - 21 - peck, by - 11, cx - 27 - peck, by - 10, 3, hex('#e8763a'))
  // 翅膀：飛的時候上下拍
  const flap = sp ? sp.flap : flying ? [-14, -4, 8, -4][i - 4] : 2
  line(img, cx + 2, by - 2, cx + 16, by + flap, 6, hex('#d99a1a'))
  if (i === 10) ellipse(img, cx - 15, by - 13, 3, 1, INK) // 被打：瞇眼
}

// ---------------------------------------------------------------- 小魚（64 × 48，面向右）

// 動作：idle 0–1、swim 2–5、leap 6–7（跳出水面：顏色亮一點、胸鰭張開、尾巴甩很大）（沒有攻擊、被打的動作）
function drawFish(img, i, ox, oy) {
  if (i > 7) return
  const cx = ox + 30
  const cy = oy + 26
  const leap = i >= 6
  const wave = [0, 1, -3, 0, 3, 0, -7, 7][i]
  ellipse(img, cx, cy, 20, 11, hex(leap ? '#8cc8ff' : '#5aa7ff'))
  if (leap) {
    line(img, cx + 2, cy + 6, cx - 6, cy + 16, 3, hex('#3f7fd6'))
    line(img, cx + 2, cy - 6, cx - 6, cy - 16, 3, hex('#3f7fd6'))
  }
  // 尾巴在左邊，游的時候擺
  for (let k = 0; k < 10; k++) line(img, cx - 18, cy, cx - 30, cy - 9 + wave + k * 2, 2, hex('#3f7fd6'))
  ellipse(img, cx + 10, cy - 3, 2.5, 3, INK)
  ellipse(img, cx - 2, cy + 3, 6, 3, hex('#ffffff', 120))
}

// ---------------------------------------------------------------- 圖示（32 × 32）

const RARITY = ['#c9ccd3', '#5aa7ff', '#b57bff', '#ffc23d']
function drawIcon(kind, color) {
  return (img, ox, oy) => {
    const c = hex(color)
    if (kind === 'shell') {
      ellipse(img, ox + 16, oy + 17, 12, 11, c)
      ellipse(img, ox + 16, oy + 17, 6, 5, hex('#ffffff', 150))
    } else if (kind === 'gem') diamond(img, ox + 16, oy + 16, 13, c)
    else if (kind === 'sword') {
      line(img, ox + 8, oy + 24, ox + 26, oy + 6, 4, c)
      line(img, ox + 6, oy + 20, ox + 12, oy + 26, 3, INK)
    } else if (kind === 'bow') {
      for (let a = -1.2; a <= 1.2; a += 0.05) dot(img, ox + 12 + Math.cos(a) * 12, oy + 16 + Math.sin(a) * 13, c)
      line(img, ox + 16, oy + 4, ox + 16, oy + 28, 1, INK)
    } else if (kind === 'shirt') {
      rect(img, ox + 9, oy + 9, 14, 18, c)
      rect(img, ox + 4, oy + 9, 6, 8, c)
      rect(img, ox + 22, oy + 9, 6, 8, c)
    } else if (kind === 'ring') {
      ellipse(img, ox + 16, oy + 18, 11, 11, c)
      ellipse(img, ox + 16, oy + 18, 6, 6, hex('#000000', 0))
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
        const d = Math.hypot(x + 0.5 - 16, y + 0.5 - 18)
        if (d < 6) img.px[((oy + y) * img.w + ox + x) * 4 + 3] = 0
      }
      diamond(img, ox + 16, oy + 7, 4, WHITE)
    } else {
      ellipse(img, ox + 16, oy + 16, 11, 11, c)
    }
  }
}

// ---------------------------------------------------------------- 組起來

const LAYER_NAMES = ['小草原', '蘑菇林', '石頭坡', '火山口', '雲上城']
const MOB_COLORS = [
  ['#7ccf6a', '#f0a04b', '#5aa7ff'],
  ['#c98a4b', '#e85d5d', '#9b7be0'],
  ['#9aa3ad', '#6c7a89', '#c2b280'],
  ['#ff7a3d', '#d94848', '#ffb84d'],
  ['#c8e6ff', '#a0c4ff', '#ffd6f0'],
]
const SHAPES = ['blob', 'cap', 'rock']
const BOSS_COLORS = ['#3fa34d', '#b5542c', '#5d6d7e', '#c0392b', '#7d5fff']

// ---------------------------------------------------------------- 背景（戰鬥畫面的比例 720:210，地面在離下緣大約 16% 的地方）

const mixColor = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k))
/** 由上往下漸層（from 到 to，畫在 y0～y1）。 */
function gradient(img, y0, y1, from, to) {
  for (let y = y0; y < y1; y++) rect(img, 0, y, img.w, 1, mixColor(hex(from), hex(to), (y - y0) / Math.max(1, y1 - y0 - 1)))
}

/** 島的預設背景：1440 × 420（剛好是戰鬥畫面的比例），天空、雲、遠山、草地。 */
function drawIslandBg() {
  const img = image(1440, 420)
  const ground = Math.round(img.h * 0.84)
  gradient(img, 0, ground, '#9fd3f5', '#eef8ff')
  for (const [x, y, s] of [[180, 70, 1], [620, 46, 1.3], [1040, 90, 0.9], [1320, 52, 1.1]]) {
    ellipse(img, x, y, 70 * s, 22 * s, WHITE)
    ellipse(img, x - 34 * s, y - 12 * s, 34 * s, 24 * s, WHITE)
    ellipse(img, x + 22 * s, y - 20 * s, 42 * s, 30 * s, WHITE)
  }
  for (let x = 0; x < img.w; x++) {
    const top = ground - 70 - Math.abs(Math.sin(x / 150)) * 60
    rect(img, x, top, 1, ground - top, hex('#a9cf8a'))
  }
  gradient(img, ground, img.h, '#8cbf5e', '#6f9e48')
  rect(img, 0, ground, img.w, 4, hex('#5d8a3a'))
  return img
}

/**
 * 洞窟：1000 × 800，比例跟戰鬥畫面不一樣。第 3 層用 crop 框出中間那一塊（地面在 476 = 300 + 210 × 84%），
 * 第 4 層不框整張用（照比例填滿、只切上面，看到的是最下面那一段，地面在 753 附近）。
 */
function drawCaveBg() {
  const img = image(1000, 800)
  gradient(img, 0, 476, '#2e2440', '#5b4a72')
  for (let x = 30; x < img.w; x += 85) {
    const len = 60 + ((x * 37) % 90)
    for (let y = 0; y < len; y++) rect(img, x - (1 - y / len) * 14, y, (1 - y / len) * 28, 1, hex('#3d3152'))
  }
  gradient(img, 476, 753, '#4a3d5c', '#3a2f4a')
  rect(img, 0, 476, img.w, 4, hex('#7a6a90'))
  for (const x of [120, 260, 420, 610, 780, 930]) diamond(img, x, 466, 10, hex('#8fe3ff', 200))
  gradient(img, 753, img.h, '#6b5a7e', '#4a3d5c')
  rect(img, 0, 753, img.w, 4, hex('#9a88b0'))
  for (const x of [80, 330, 560, 850]) diamond(img, x, 744, 8, hex('#ffd36b', 220))
  return img
}

function build() {
  fs.rmSync(out, { recursive: true, force: true })
  // 圖照用途分資料夾（docs/skins.md「圖片的資料夾」）：角色、怪物、道具（圖示）、其他
  for (const cat of ['characters', 'monsters', 'items']) fs.mkdirSync(path.join(out, 'images', cat), { recursive: true })
  const save = (name, img) => fs.writeFileSync(path.join(out, 'images', FOLDER[name.replace(/\.png$/, '')], name), encodePng(img))

  save('swordsman.png', sheet(64, 80, 7, 2, drawHero('#4d7bd6', '#d8dde6')))
  save('archer.png', sheet(64, 80, 7, 2, drawHero('#3fa36b', '#a0703c')))
  for (let L = 0; L < 5; L++) {
    save(`mobs${L + 1}.png`, sheet(56, 48, 8, 3, (img, i, ox, oy) => drawBlob(MOB_COLORS[L][Math.floor(i / 8)], SHAPES[Math.floor(i / 8)])(img, i, ox, oy, 56, 48)))
  }
  save('bosses.png', sheet(112, 96, 8, 5, (img, i, ox, oy) => drawBlob(BOSS_COLORS[Math.floor(i / 8)], SHAPES[Math.floor(i / 8) % 3])(img, i, ox, oy, 112, 96)))
  // 圖示：收藏品 0–24（每層 5 個）、劍 25–29、弓 30–34、劍士上衣 35–39、弓手上衣 40–44、飾品 45–49、材料 50–51
  const icons = image(32 * 8, 32 * 7)
  const at = (n) => [(n % 8) * 32, Math.floor(n / 8) * 32]
  for (let L = 0; L < 5; L++) {
    for (let r = 0; r < 5; r++) drawIcon(r === 4 ? 'gem' : ['shell', 'shell', 'gem', 'gem'][r], r === 4 ? '#ff6b9a' : RARITY[r])(icons, ...at(L * 5 + r))
  }
  const tier = ['#b0b8c0', '#5aa7ff', '#7bd389', '#b57bff', '#ffc23d']
  for (let t = 0; t < 5; t++) {
    drawIcon('sword', tier[t])(icons, ...at(25 + t))
    drawIcon('bow', tier[t])(icons, ...at(30 + t))
    drawIcon('shirt', tier[t])(icons, ...at(35 + t))
    drawIcon('shirt', ['#9fd6b0', '#6bbf8a', '#3fa36b', '#2d7a4f', '#1f5537'][t])(icons, ...at(40 + t))
    drawIcon('ring', tier[t])(icons, ...at(45 + t))
  }
  drawIcon('leaf', '#e8763a')(icons, ...at(50))
  drawIcon('gem', '#ff5a5a')(icons, ...at(51))
  save('icons.png', icons)
  save('slimeleft.png', sheet(64, 60, 6, 2, drawSlimeLeft))
  save('bird.png', sheet(64, 64, 6, 3, drawBirdLeft))
  save('fish.png', sheet(64, 48, 8, 1, drawFish))
  fs.mkdirSync(path.join(out, 'images', 'backgrounds'), { recursive: true })
  fs.writeFileSync(path.join(out, 'images', 'backgrounds', 'island.png'), encodePng(drawIslandBg()))
  fs.writeFileSync(path.join(out, 'images', 'backgrounds', 'cave.png'), encodePng(drawCaveBg()))

  const heroAnims = (sheetId) => ({
    // 劍士的站著、攻擊有兩個版本（隨機挑一個播）
    idle: sheetId === 'swordsman'
      ? [{ sheet: sheetId, from: 0, count: 2, fps: 3 }, { sheet: sheetId, frames: [0, 0, 9, 0], fps: 3 }]
      : { sheet: sheetId, from: 0, count: 2, fps: 3 },
    walk: { sheet: sheetId, from: 2, count: 4, fps: 8 },
    attack: sheetId === 'swordsman'
      ? [{ sheet: sheetId, from: 6, count: 3, fps: 10 }, { sheet: sheetId, frames: [8, 7, 6], fps: 10 }]
      : { sheet: sheetId, from: 6, count: 3, fps: 10 },
    hit: { sheet: sheetId, from: 9, count: 1 },
    sleep: { sheet: sheetId, from: 10, count: 2, fps: 2 },
    climb: { sheet: sheetId, from: 12, count: 2, fps: 4 },
    ...(sheetId === 'swordsman' ? {
      // 像黑熊：只有 climb（扒著牆、爬到視窗上坐著）；基本動作都給
      run: { sheet: sheetId, frames: [2, 3, 4, 5], fps: 14 },
      sit: { sheet: sheetId, frames: [0] },
      held: { sheet: sheetId, frames: [9] },
      fall: { sheet: sheetId, frames: [9, 6], fps: 6 },
      startle: { sheet: sheetId, frames: [9, 0], fps: 8 },
      dizzy: { sheet: sheetId, frames: [9, 0, 9, 1], fps: 5 },
      faint: { sheet: sheetId, from: 10, count: 2, fps: 1 },
      pounce: { sheet: sheetId, from: 6, count: 3, fps: 10 },
      type: { sheet: sheetId, frames: [6, 7], fps: 6 },
    } : {
      // 像螃蟹：climb + hang（沿著牆爬、倒掛）；基本動作都沒給，用代替的
      hang: { sheet: sheetId, from: 2, count: 4, fps: 8 },
    }),
  })
  const mob = (sheetId, k, id, name, fact, scale) => ({
    id,
    name,
    fact,
    ...(scale ? { scale } : {}),
    anims: {
      idle: { sheet: sheetId, from: k * 8, count: 2, fps: 3 },
      walk: { sheet: sheetId, from: k * 8 + 2, count: 2, fps: 6 },
      hit: { sheet: sheetId, from: k * 8 + 4, count: 1 },
      die: { sheet: sheetId, from: k * 8 + 5, count: 3, fps: 6 },
    },
  })
  // 面向左、腳底有空白、frames 列格子、每格不一樣長、有攻擊動作的怪物
  const SLIME_LEFT = {
    id: 'mob1-1',
    name: '左看史萊姆',
    fact: '面向左邊、腳底下有空白的替代怪物（測 faceLeft、anchorY、delays、攻擊動作）。',
    anims: {
      idle: { sheet: 'slimeleft', frames: [0, 1, 2, 1], fps: 4 },
      walk: { sheet: 'slimeleft', from: 3, count: 2, fps: 6 },
      attack: [
        { sheet: 'slimeleft', from: 5, count: 3, delays: [150, 80, 250] },
        { sheet: 'slimeleft', frames: [5, 7, 7, 5], delays: [100, 120, 120, 150] },
      ],
      hit: { sheet: 'slimeleft', from: 8, count: 1 },
      die: { sheet: 'slimeleft', from: 9, count: 3, delays: [100, 100, 400] },
    },
  }
  // 第二張地圖：借水域、什麼圖示都沒給（測代替的畫法）
  const seaMob = (L, k) => {
    const m = mob(`mobs${L + 1}`, k, `sea${L + 1}-${k + 1}`, `海${['軟軟', '菇菇', '石石'][k]} ${L + 1}`, '第二張地圖的替代怪物。')
    return m
  }
  const SEA = {
    id: 'sea',
    name: '測試之海',
    base: 'water',
    intro: '沒給顏色、材料和飾品沒給圖示、一半收藏品沒給圖示的地圖（測代替的畫法）。',
    materials: { common: { name: '小貝殼' }, rare: { name: '藍珍珠' } },
    layers: ['淺灘', '海草區', '珊瑚礁', '沉船', '深海'].map((ln, L) => ({
      name: ln,
      enemies: [0, 1].map((k) => seaMob(L, k)),
      boss: mob('bosses', L, `seaboss${L + 1}`, `${ln}的大頭目`, '第二張地圖的替代頭目。', 1.2),
      treasures: ['普通', '稀有', '史詩', '傳說'].map((r, i) => ({
        id: `sea${L + 1}-tr${i + 1}`,
        name: `${ln}的${r}貝殼`,
        fact: i < 2 ? '有給圖示。' : '沒給圖示，用原本的畫法代替。',
        ...(i < 2 ? { icon: { sheet: 'icons', frame: L * 5 + i } } : {}),
      })),
    })),
  }

  const pack = {
    format: 1,
    id: 'sample',
    name: '替代圖測試包',
    author: 'Pawformance',
    sheets: {
      swordsman: { file: img('swordsman'), frameW: 64, frameH: 80 },
      archer: { file: img('archer'), frameW: 64, frameH: 80 },
      ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`mobs${n}`, { file: img(`mobs${n}`), frameW: 56, frameH: 48 }])),
      bosses: { file: img('bosses'), frameW: 112, frameH: 96 },
      icons: { file: img('icons'), frameW: 32, frameH: 32 },
      // 面向左、腳底下有空白（跟很多遊戲素材的圖一樣）
      slimeleft: { file: img('slimeleft'), frameW: 64, frameH: 60, faceLeft: true, anchorY: 6 },
      bird: { file: img('bird'), frameW: 64, frameH: 64, faceLeft: true, anchorY: 4 },
      fish: { file: img('fish'), frameW: 64, frameH: 48 },
    },
    maps: [SEA, {
      id: 'island',
      name: '測試之島',
      base: 'land',
      intro: '用程式畫的替代圖，測試造型包的地圖、怪物、收藏品和角色。',
      colors: ['#cfe8b0', '#f4fbe9', '#8cbf5e'],
      series: '測試戒指',
      materials: { common: { name: '小葉子', icon: { sheet: 'icons', frame: 50 } }, rare: { name: '紅寶石', icon: { sheet: 'icons', frame: 51 } } },
      accNames: ['木頭戒指', '藍色戒指', '綠色戒指', '紫色戒指', '黃金戒指'],
      accIcons: [45, 46, 47, 48, 49].map((f) => ({ sheet: 'icons', frame: f })),
      // 背景圖：地圖預設一張；第 3 層換成洞窟、用 crop 框一塊，第 4 層同一張不框（照比例填滿）
      background: 'images/backgrounds/island.png',
      layers: LAYER_NAMES.map((ln, L) => ({
        name: ln,
        ...(L === 2 ? { background: { file: 'images/backgrounds/cave.png', crop: [140, 300, 720, 210] } } : {}),
        ...(L === 3 ? { background: 'images/backgrounds/cave.png' } : {}),
        enemies: SHAPES.map((shape, k) => {
          if (L === 0 && k === 0) return SLIME_LEFT
          const m = mob(`mobs${L + 1}`, k, `mob${L + 1}-${k + 1}`, `${['軟軟', '菇菇', '石石'][k]}怪 ${L + 1}`, `第 ${L + 1} 層的替代怪物，形狀是${['圓', '香菇', '菱形'][k]}。`)
          // 只有站著的動作：走進來、被打、倒下都用程式的效果代替
          if (L === 1 && k === 2) m.anims = { idle: m.anims.idle }
          return m
        }),
        boss: mob('bosses', L, `boss${L + 1}`, `${ln}的頭目`, `第 ${L + 1} 層的替代頭目。`, 1.4),
        treasures: ['普通', '稀有', '史詩', '傳說'].map((r, i) => ({ id: `tr${L + 1}-${i + 1}`, name: `${ln}的${r}寶物`, fact: `第 ${L + 1} 層的替代收藏品（${r}）。`, icon: { sheet: 'icons', frame: L * 5 + i } })),
        hard: { id: `tr${L + 1}-hard`, name: `${ln}的困難寶物`, fact: '困難以上才挖得到。', icon: { sheet: 'icons', frame: L * 5 + 4 } },
      })),
    }],
    characters: [
      {
        id: 'swordsman',
        name: '測試劍士',
        map: 'island',
        trait: '像黑熊的替代角色：扒著牆爬、爬到視窗上坐著',
        size: 64,
        ap: { str: 4, dex: 1, int: 2, luk: 1 }, // Lv.1 的 8 點怎麼分（之後重新設定「照預設」也照這個比例）
        anims: heroAnims('swordsman'),
        weapon: { names: ['木劍', '鐵劍', '鋼劍', '秘銀劍', '黃金劍'], icons: [25, 26, 27, 28, 29].map((f) => ({ sheet: 'icons', frame: f })), sig: 'atkP' },
        armor: { names: ['布衣', '皮甲', '鎖甲', '秘銀甲', '黃金甲'], icons: [35, 36, 37, 38, 39].map((f) => ({ sheet: 'icons', frame: f })), main: 'def' },
      },
      {
        id: 'archer',
        name: '測試弓手',
        map: 'island',
        trait: '像螃蟹的替代角色：沿著牆爬、倒掛在天花板',
        size: 64,
        ap: { str: 1, dex: 4, int: 1, luk: 2 },
        anims: heroAnims('archer'),
        weapon: { names: ['木弓', '短弓', '長弓', '複合弓', '黃金弓'], icons: [30, 31, 32, 33, 34].map((f) => ({ sheet: 'icons', frame: f })), sig: 'crit' },
        armor: { names: ['綠布衣', '獵人皮衣', '森林外套', '精靈斗篷', '黃金斗篷'], icons: [40, 41, 42, 43, 44].map((f) => ({ sheet: 'icons', frame: f })), main: 'hp', sig: 'eva' },
      },
      {
        // 飛行型：面向左的圖（faceLeft）、腳底下有空白（anchorY），move 沒寫，有 fly 就自動是飛的
        id: 'bird',
        name: '測試小鳥',
        map: 'island',
        trait: '面向左邊的替代角色，會飛',
        size: 56,
        ap: { str: 1, dex: 3, int: 2, luk: 2 },
        anims: {
          idle: { sheet: 'bird', from: 0, count: 2, fps: 3 },
          walk: { sheet: 'bird', from: 2, count: 2, fps: 6 },
          fly: { sheet: 'bird', from: 4, count: 4, fps: 10 },
          takeoff: { sheet: 'bird', from: 11, count: 2, delays: [150, 150] }, // 起飛、降落：桌面上用（docs/skins.md「解鎖的動作」）
          land: { sheet: 'bird', from: 13, count: 2, delays: [150, 200] },
          attack: { sheet: 'bird', from: 8, count: 2, delays: [120, 220] },
          hit: { sheet: 'bird', from: 10, count: 1 },
        },
        weapon: { names: ['小喙套', '鐵喙套', '鋼喙套', '秘銀喙套', '黃金喙套'], icons: [25, 26, 27, 28, 29].map((f) => ({ sheet: 'icons', frame: f })), sig: 'spdP' },
        armor: { names: ['羽毛圍巾', '雲朵圍巾', '彩虹圍巾', '星光圍巾', '黃金圍巾'], icons: [35, 36, 37, 38, 39].map((f) => ({ sheet: 'icons', frame: f })) },
      },
      {
        // 游泳型：沒有攻擊、被打的動作，裝備沒給圖示（都用代替的）
        id: 'fish',
        name: '測試小魚',
        map: 'sea',
        trait: '沒有攻擊、被打動作的替代角色，會游',
        size: 48,
        move: 'swim',
        aquatic: true, // 一直待在水裡、不上岸（像鮭魚）；有 leap 的圖會偶爾跳出水面
        anims: {
          idle: { sheet: 'fish', from: 0, count: 2, fps: 2 },
          walk: { sheet: 'fish', from: 0, count: 2, fps: 4 },
          swim: { sheet: 'fish', from: 2, count: 4, fps: 8 },
          leap: { sheet: 'fish', from: 6, count: 2, fps: 10 },
        },
      },
    ],
  }
  fs.writeFileSync(path.join(out, 'pack.json'), JSON.stringify(pack, null, 2))
  let bytes = 0
  for (const f of fs.readdirSync(path.join(out, 'images'), { recursive: true })) {
    const st = fs.statSync(path.join(out, 'images', f))
    if (st.isFile()) bytes += st.size
  }
  console.log(`替代圖測試包：${out}（圖片共 ${(bytes / 1024).toFixed(1)} KB）`)
}

build()
