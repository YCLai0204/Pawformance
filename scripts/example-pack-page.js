// 範例造型包的圖（scripts/example-pack.js 在隱藏視窗裡跑這支）：用 Pawformance 自己的畫法
// （黑熊、螃蟹、小鳥、櫻花鉤吻鮭、冒險模式的 Q 版怪物和圖示）一格一格畫好、拼成 sprite sheet，順便寫好 pack.json。
// 回傳 { sheets: { 名字: { folder, dataUrl } }, pack }。
;(async () => {
  const TAU = Math.PI * 2
  const MA = window.MascotArt
  const RA = window.RpgArt
  const range = (n) => Array.from({ length: n }, (_, i) => i)

  // ---------------------------------------------------------------- 拼 sprite sheet

  // 每一格先畫在大畫布上，腳底在 (FX, FY)；全部畫完再照所有格子合起來的範圍切成一樣大的格子
  const TEMP = 420
  const FX = 210
  const FY = 320
  const MARGIN = 2 // 格子邊緣留白（造型包的建議：圖不要貼著格子的邊）

  function render(draw) {
    const cv = document.createElement('canvas')
    cv.width = TEMP
    cv.height = TEMP
    const c = cv.getContext('2d')
    c.translate(FX, FY)
    draw(c)
    return cv
  }

  function bbox(cv) {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1
    for (let y = 0; y < cv.height; y++) {
      for (let x = 0; x < cv.width; x++) {
        if (d[(y * cv.width + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
      }
    }
    return x1 < 0 ? null : { x0, y0, x1, y1 }
  }

  /**
   * 一組格子拼成一張圖：格子大小是所有格子合起來的範圍（左右對稱，腳底在格子的中間），
   * anchorY 是腳底離格子下緣多遠（有東西畫在腳底下面的時候不是 0）。
   */
  function makeSheet(frames, cols) {
    const cvs = frames.map(render)
    let x0 = FX, y0 = FY, x1 = FX, y1 = FY
    for (const cv of cvs) {
      const b = bbox(cv)
      if (!b) continue
      x0 = Math.min(x0, b.x0)
      y0 = Math.min(y0, b.y0)
      x1 = Math.max(x1, b.x1)
      y1 = Math.max(y1, b.y1)
    }
    const half = Math.max(FX - x0, x1 + 1 - FX) + MARGIN
    const frameW = half * 2
    const top = y0 - MARGIN
    const bottom = y1 + 1 + MARGIN
    const frameH = bottom - top
    cols = Math.min(cols, cvs.length)
    const rows = Math.ceil(cvs.length / cols)
    const sheet = document.createElement('canvas')
    sheet.width = frameW * cols
    sheet.height = frameH * rows
    const s = sheet.getContext('2d')
    cvs.forEach((cv, i) => s.drawImage(cv, FX - half, top, frameW, frameH, (i % cols) * frameW, Math.floor(i / cols) * frameH, frameW, frameH))
    return { dataUrl: sheet.toDataURL('image/png'), frameW, frameH, anchorY: bottom - FY, count: cvs.length }
  }

  /** 以腳底為原點變形（往前撲、往後仰、淡掉）再畫。 */
  const xf = ({ tx = 0, ty = 0, rot = 0, sx = 1, sy = 1, alpha = 1 }, draw) => (c) => {
    c.save()
    c.globalAlpha = alpha
    c.translate(tx, ty)
    c.rotate(rot)
    c.scale(sx, sy)
    draw(c)
    c.restore()
  }

  /** 畫好之後整格移到腳底中間（躺下來這種轉過的圖用）。 */
  const settle = (draw) => {
    const b = bbox(render(draw))
    return xf({ tx: FX - (b.x0 + b.x1 + 1) / 2, ty: FY - (b.y1 + 1) }, draw)
  }

  // ---------------------------------------------------------------- 角色

  // 台灣黑熊：走路型，有爬牆（climb）沒有倒掛 → 像原本的黑熊扒著牆爬、爬上視窗坐著（sit）
  const bear = (o = {}) => (c) => MA.bear.draw(c, { scale: 1, shadow: false, time: 0, ...o })
  // 爬牆的格子：桌面上扒在牆上時，格子的中間離牆 25 px（app.js 的 CLIMB_GAP，大小 100% 時），圖畫成牆在右邊；
  // 黑熊的爪子伸得比 25 px 遠，整格往回移一點，讓最外面的爪子剛好碰到牆，不會跑到螢幕外面
  const reach = 25
  const climbBox = bbox(render(bear({ pose: 'climb', wall: 1 })))
  const climbShift = reach - (climbBox.x1 + 1 - FX)
  const bearClimb = (o) => xf({ tx: climbShift }, bear({ pose: 'climb', wall: 1, ...o }))
  const bearFrames = [
    bear(), bear({ blink: 1 }), bear({ look: -0.9 }), bear({ look: 0.9 }), // 0–3 站著（眨眼、左右看）
    ...range(6).map((i) => bear({ pose: 'walk', speed: 60, phase: (i / 6) * TAU, look: 1 })), // 4–9 走路
    ...range(6).map((i) => bear({ pose: 'run', speed: 220, phase: (i / 6) * TAU })), // 10–15 跑
    ...range(4).map((i) => bearClimb({ phase: (i / 4) * TAU })), // 16–19 爬牆（往回移，爪子剛好碰到牆）
    bear({ pose: 'sit' }), bear({ pose: 'sit', blink: 1 }), // 20 坐著、21 睡覺（坐著打瞌睡）
    bear({ pose: 'type', bash: [1, 0] }), bear({ pose: 'type', bash: [0, 1] }), // 22–23 打字
    bear({ pose: 'held', phase: 0 }), bear({ pose: 'held', phase: Math.PI }), // 24–25 被抓著
    bear({ pose: 'fall', phase: 0 }), bear({ pose: 'fall', phase: Math.PI }), // 26–27 掉下來
    xf({ rot: -0.12, tx: -3 }, bear({ look: 1 })), xf({ rot: 0.22, tx: 12 }, bear({ look: 1 })), xf({ rot: 0.06, tx: 4 }, bear({ look: 1 })), // 28–30 攻擊 1
    xf({ tx: -4 }, bear({ pose: 'run', speed: 220 })), xf({ tx: 14 }, bear({ pose: 'run', speed: 220, phase: Math.PI })), // 31–32 攻擊 2
    xf({ rot: -0.18, tx: -6 }, bear({ blink: 1 })), xf({ rot: -0.08, tx: -3 }, bear({ blink: 1 })), // 33–34 被打
    xf({ sx: 0.94, sy: 1.06 }, bear({ pose: 'held', phase: 0 })), xf({ sx: 1.08, sy: 0.92 }, bear({ blink: 1 })), // 35–36 被戳：嚇一跳、縮回來
    ...range(8).map((i) => xf({ rot: Math.sin((i / 8) * TAU) * 0.1 }, bear({ blink: i % 4 === 2 ? 1 : 0, look: -Math.sin((i / 8) * TAU) * 0.9 }))), // 37–44 頭暈：左右晃（有圖的話程式不會再晃）
    settle(xf({ rot: -Math.PI / 2 }, bear({ blink: 1 }))), settle(xf({ rot: -Math.PI / 2, sx: 1.04, sy: 0.97 }, bear({ blink: 1 }))), // 45–46 累倒：躺著喘氣
    xf({ tx: 6, ty: -4, rot: 0.2 }, bear({ pose: 'run', speed: 220 })), xf({ tx: 10, ty: -6, rot: 0.3 }, bear({ pose: 'run', speed: 220, phase: Math.PI })), // 47–48 撲游標：在空中往前撲
  ]

  // 螃蟹：走路型，有爬牆也有倒掛 → 沿著螢幕四周爬、倒掛在天花板（爬牆、倒掛直接用走路的格子，程式會把圖轉過去）
  const crab = (o = {}) => (c) => window.CrabArt.drawCrab(c, { scale: 1, hue: 186, shadow: false, time: 0, ...o })
  const crabFrames = [
    crab(), crab({ blink: 1 }), // 0–1 站著
    ...range(6).map((i) => crab({ speed: 80, phase: (i / 6) * TAU })), // 2–7 走路（也拿來爬牆、倒掛）
    crab({ bash: [0.95, 0.95], blink: 1 }), // 8 睡覺：兩隻螯垂在地上
    crab({ bash: [1, 0.2] }), crab({ bash: [0.2, 1] }), // 9–10 打字：兩隻螯輪流拍
    crab({ speed: 400, phase: 0 }), crab({ speed: 400, phase: Math.PI }), // 11–12 被抓著：腳亂踢
    xf({ tx: -3 }, crab({ bash: [0.2, 0.2] })), xf({ tx: 12 }, crab({ bash: [1, 1] })), xf({ tx: 4 }, crab({ bash: [0.6, 0.6] })), // 13–15 攻擊：螯夾下去
    xf({ rot: -0.15, tx: -6 }, crab({ blink: 1 })), // 16 被打
  ]

  // 小鳥：飛行型（有 fly 就自動是飛的），起飛、降落有自己的圖
  const bird = (o = {}) => (c) => window.BirdArt.drawBird(c, { scale: 1, shadow: false, time: 0, legs: 'stand', spread: 0, flap: 0, ...o })
  const birdFrames = [
    bird(), bird({ blink: 1 }), // 0–1 站著
    ...range(4).map((i) => bird({ legs: 'walk', speed: 40, phase: (i / 4) * TAU })), // 2–5 走路
    ...range(4).map((i) => bird({ legs: 'tuck', spread: 1, flap: (i / 4) * TAU, speed: 200 })), // 6–9 飛
    bird({ spread: 0.6, flap: 1.6, squash: 0.4 }), bird({ legs: 'dangle', spread: 1, flap: -1.2 }), // 10–11 起飛：蹲一下、往上拍
    bird({ legs: 'dangle', spread: 1, flap: 1.4 }), bird({ spread: 0.3, flap: 0.6, squash: 0.5 }), // 12–13 降落：腳伸出去、站穩
    bird({ blink: 1, fluff: 1, peck: 0.3, headTilt: 0.25 }), // 14 睡覺：羽毛蓬起來
    bird({ legs: 'dangle', spread: 1, flap: 0 }), bird({ legs: 'dangle', spread: 1, flap: Math.PI }), // 15–16 被抓著
    bird({ peck: 0 }), bird({ peck: 0.7 }), bird({ peck: 1 }), // 17–19 攻擊：往前啄（每格停的時間不一樣，用 delays）
    bird({ blink: 1, fluff: 0.8, tilt: -0.3 }), // 20 被打
  ]

  // 櫻花鉤吻鮭：游泳型、一直待在水裡（aquatic）、會跳出水面（leap）；故意畫成面向左，示範 faceLeft
  const fish = (o = {}) => (c) => MA.salmon.draw(c, { scale: 1, dir: -1, pose: 'swim', time: 0, ...o })
  const fishFrames = [
    ...range(6).map((i) => fish({ phase: (i / 6) * TAU })), // 0–5 游
    fish({ pose: 'leap', phase: 0 }), fish({ pose: 'leap', phase: Math.PI }), // 6–7 跳出水面
    fish({ pose: 'held', time: 0 }), fish({ pose: 'held', time: 400 }), // 8–9 被抓著：扭來扭去
    xf({ tx: 3 }, fish({ phase: 0 })), xf({ tx: -12 }, fish({ phase: Math.PI })), // 10–11 攻擊：往前（面向的左邊）衝
    fish({ flinch: 1 }), // 12 被打
  ]

  // ---------------------------------------------------------------- 怪物

  /** 一隻怪物：Q 版圖照實際畫出來的範圍把下緣對到腳底；一般怪物 12 格，頭目多 3 格攻擊。 */
  function foeFrames(art, size, boss) {
    const probe = render((c) => {
      c.translate(-size / 2, -size)
      RA.draw(c, 'enemy', art, size)
    })
    const b = bbox(probe)
    const drop = b ? FY - 1 - b.y1 : 0 // 往下移這麼多，圖的下緣剛好在腳底
    const base = (o = {}) => (c) => {
      c.save()
      c.translate(-size / 2, -size + drop)
      RA.draw(c, 'enemy', art, size, o)
      c.restore()
    }
    const out = [
      ...[[1, 1], [1.02, 0.97], [1.03, 0.95], [1.02, 0.97]].map(([sx, sy]) => xf({ sx, sy }, base())), // 站著：呼吸
      ...[[0, 0], [-5, 0.04], [-7, 0], [-5, -0.04]].map(([ty, rot]) => xf({ ty, rot }, base())), // 走路：一跳一跳
      xf({ rot: -0.15, tx: -8 }, base({ blink: true })), // 被打
      // 倒下：往下壓扁、慢慢淡掉（不整隻轉倒，轉倒會跑到地面下面，格子要留很多空白，戰鬥時看起來就變小了）
      xf({ rot: -0.12, sx: 1.06, sy: 0.8, alpha: 0.9 }, base({ blink: true })), xf({ rot: -0.06, sx: 1.12, sy: 0.55, alpha: 0.6 }, base({ blink: true })), xf({ sx: 1.18, sy: 0.3, alpha: 0.3 }, base({ blink: true })),
    ]
    if (boss) out.push(xf({ rot: -0.12, tx: -6 }, base()), xf({ rot: 0.15, tx: 16, sx: 1.05, sy: 1.05 }, base()), xf({ rot: 0.05, tx: 6 }, base())) // 攻擊
    return out
  }

  // more：scale（戰鬥畫面放大幾倍）、attack（一般怪物也有攻擊的圖）；收藏品的 rarity（稀有度）
  const foe = (id, name, fact, art, more = {}) => ({ id, name, fact, art, ...more })
  const tr = (id, name, fact, art, rarity) => ({ id, name, fact, art, rarity })
  const LAYERS = [
    {
      name: '草地',
      enemies: [
        foe('ant', '小紅蟻', '排成一列搬餅乾屑，一隻被打到，後面的會停下來看。', { shape: 'ant', c: ['#c8442f', '#7a2416'] }),
        foe('snail', '慢吞吞蝸牛', '走得很慢，但是從來不會遲到。', { shape: 'snail', c: ['#8b6a3a', '#f08cb0'] }),
      ],
      boss: foe('frog-king', '呱呱大王', '草地的老大，叫聲大到整個後院都聽得到。', { shape: 'frog', c: ['#7fb04a', '#3f6a22'], v: 'tree' }),
      treasures: [
        tr('clover', '幸運草', '四片葉子的比較難找，三片的到處都是。', { shape: 'clover', c: ['#5fbf4a', '#f4f1e8'] }),
        tr('acorn', '橡實', '松鼠藏起來然後忘記放在哪裡的那一顆。', { shape: 'acorn', c: ['#8a5a2e', '#c9a35a'] }),
        tr('sprout', '小芽', '昨天還沒有，今天突然冒出來了。', { shape: 'sprout', c: ['#6a9a3a', '#8a5a3a'] }),
        tr('feather', '鳥的羽毛', '不知道是哪一隻鳥掉的，可能是桌面上那一隻。', { shape: 'feather', c: ['#f6a53b', '#fff3dc'], v: 'plume' }),
      ],
      hard: tr('firefly', '螢火蟲的光', '困難以上才看得到：只有晚上、很安靜的時候才出來。', { shape: 'firefly', c: ['#f0f060', '#2a2a30'] }),
    },
    {
      name: '花圃',
      enemies: [
        foe('lizard', '綠蜥蜴', '在花盆後面曬太陽，被看到就裝作是一片葉子。', { shape: 'lizard', c: ['#5fae3c', '#2f6a22'], v: 'spikes' }),
        foe('skink', '亮亮石龍子', '身體亮亮滑滑的，抓不太到。', { shape: 'skink', c: ['#7a6a4a', '#c9b48a'] }),
      ],
      boss: foe('anole-king', '變色蜥蜴王', '生氣的時候會把喉嚨的皮撐開，看起來大一倍。', { shape: 'anole', c: ['#9a7b52', '#e3c08a'] }),
      treasures: [
        tr('flower', '小花', '花圃裡開得最早的那一朵。', { shape: 'orchid', c: ['#f0a6c8', '#5fa04a'] }),
        tr('beetle', '甲蟲殼', '亮亮的，像一顆小寶石。', { shape: 'beetle', c: ['#4a2a1a', '#8a5a3a'], v: 'stag' }),
        tr('cicada', '蟬殼', '蟬長大之後留下來的外套。', { shape: 'cicada', c: ['#c99a5a', '#8a5f2e'] }),
        tr('fig', '小果子', '鳥最喜歡的點心。', { shape: 'fig', c: ['#6a8a3a', '#e8d27a'] }),
      ],
    },
    {
      name: '水池',
      enemies: [
        foe('pond-fish', '池塘魚', '一直在水裡繞圈圈，好像在找東西。', { shape: 'fish', c: ['#5a4a3a', '#c9a87a'], v: 'pleco' }),
        foe('crayfish', '小龍蝦', '舉著兩隻大螯，看起來很兇其實很膽小。', { shape: 'crayfish', c: ['#c8402a', '#7a2416'] }),
      ],
      boss: foe('toad-king', '大肚蛙', '一下雨就跑出來唱歌，肚子鼓得圓圓的。', { shape: 'kaloula', c: ['#6b4a2e', '#e6a24a'] }),
      treasures: [
        tr('pond-shell', '螺殼', '空的，裡面的主人搬家了。', { shape: 'snailshell', c: ['#e8a86a', '#f8e0c0'] }),
        tr('clam', '小貝殼', '水池底下撿到的，不知道怎麼跑來的。', { shape: 'clam', c: ['#d8c8a8', '#8a7a5a'] }),
        tr('marble', '玻璃珠', '被水磨得圓圓的，對著光會變顏色。', { shape: 'seaglass', c: ['#7ad0b0', '#c8f0e0'] }),
        tr('red-stone', '紅色小石頭', '水池裡最紅的一顆，大家都想要。', { shape: 'coral', c: ['#e8403a', '#ff9a8a'] }),
      ],
    },
    {
      name: '倉庫',
      enemies: [
        foe('battery', '舊電池', '還剩一點點電，偶爾會發出嗡嗡聲。', { shape: 'battery', c: ['#3a3f4a', '#e6c24a'] }),
        foe('bottle', '空瓶子', '風吹過瓶口會發出聲音，晚上有點可怕。', { shape: 'bottle', c: ['#f2d23a', '#ffffff'] }),
      ],
      boss: foe('barrel-boss', '大鐵桶', '倉庫最裡面的大桶子，裡面裝什麼沒有人知道。', { shape: 'barrel', c: ['#6a7a3a', '#e6d23a'] }),
      treasures: [
        tr('coal', '煤炭', '黑黑的，摸了手會變黑。', { shape: 'coal', c: ['#2a2a2e', '#5a5a62'] }),
        tr('yellow-crystal', '黃水晶', '倉庫角落閃閃發亮的東西。', { shape: 'crystal', c: ['#f2e04a', '#fff6a0'] }),
        tr('fossil', '化石', '說不定是很久很久以前的大蜥蜴。', { shape: 'fossil', c: ['#d8c8a8', '#8a7a5a'], v: 'croc' }),
        tr('jade', '綠玉', '包在舊布裡，像是誰藏起來的寶貝。', { shape: 'jade', c: ['#5fbf8a', '#c8f0d8'] }),
      ],
    },
    {
      name: '屋頂',
      enemies: [
        foe('balloon', '飛走的氣球', '從生日派對逃出來的，卡在屋頂上下不去。', { shape: 'balloon', c: ['#f06c8a', '#ffffff'] }),
        foe('rain-cloud', '小雨雲', '只在一小塊地方下雨，跟著你走。', { shape: 'cloud', c: ['#8f9aa5', '#9fe0a0'], v: 'rain' }),
      ],
      boss: foe('storm', '大風暴', '屋頂的最後一關，轉得越快越難打。', { shape: 'typhoon', c: ['#6fa6d6', '#e8f3ff'] }),
      treasures: [
        tr('ice', '冰晶', '冬天的早上屋頂上才有。', { shape: 'snow', c: ['#bfe8ff', '#ffffff'] }),
        tr('cat-print', '貓的腳印', '有一隻貓常常在屋頂上散步。', { shape: 'paw', c: ['#e8d6b0', '#5a4632'], v: 'cat' }),
        tr('gold-coin', '金幣', '從屋簷的縫裡掉出來的。', { shape: 'gold', c: ['#f2c641', '#fff0a0'] }),
        tr('star-sand', '星星石', '晚上看起來像一顆小星星。', { shape: 'crystal', c: ['#c9a8f0', '#f0e8ff'] }),
      ],
    },
    {
      // 第 6 層：示範地圖不一定 5 層、收藏品少於 4 個時自己寫稀有度、一般怪物放大和攻擊
      name: '雲端',
      enemies: [
        foe('plastic-bag', '飛上天的塑膠袋', '被風吹到雲上，飄來飄去找不到地方降落。', { shape: 'windbag', c: ['#f6d04a', '#e8403a'] }),
        foe('sparrow', '愛吵的麻雀', '一大早就在窗外吵，還搶走了你的餅乾。', { shape: 'bird', c: ['#8a5a3a', '#e8d6b0'] }, { scale: 1.3, attack: true }),
      ],
      boss: foe('thunder', '打雷雲', '後院最高的地方，一生氣就轟隆隆。', { shape: 'cloud', c: ['#5a6070', '#f6d04a'], v: 'big' }),
      treasures: [
        tr('raindrop', '雨滴', '從雲上掉下來之前接住的那一滴。', { shape: 'drop', c: ['#7ad0ff', '#e8f6ff'] }, 'common'),
        tr('lark-feather', '雲雀的羽毛', '飛得很高的鳥才會留下來。', { shape: 'feather', c: ['#c9a87a', '#fff3dc'], v: 'plume' }, 'rare'),
        tr('rainbow', '彩虹石', '下完雨才找得到，七種顏色都在裡面。', { shape: 'cabochon', c: ['#f06c8a', '#7ad0ff'] }, 'legendary'),
      ],
    },
  ]

  // ---------------------------------------------------------------- 圖示（40 × 40，一張圖切 8 欄）

  const ICON = 40
  const iconDraws = []
  const addIcon = (draw) => iconDraws.push(draw) - 1
  const iconOf = (kind, art, hue = 0) => addIcon((c) => {
    if (hue) c.filter = `hue-rotate(${hue}deg)`
    RA.draw(c, kind, art, ICON)
    c.filter = 'none'
  })
  const layerIcons = LAYERS.map((L) => ({ treasures: L.treasures.map((t) => iconOf('treasure', t.art)), hard: L.hard ? iconOf('treasure', L.hard.art) : null }))
  const matCommon = iconOf('material', 'ore')
  const matRare = iconOf('material', 'windgem')
  const accIcons = ['land', 'sky', 'water', 'land', 'sky'].map((r, i) => iconOf('gear', { kind: 'acc', region: r }, i >= 3 ? 140 : 0))
  const tierHue = [0, 160, 220, 280, 40] // 每升一層換一個顏色
  const bearWeapon = tierHue.map((h) => iconOf('gear', { kind: 'weapon', region: 'land' }, h))
  const bearArmor = tierHue.map((h) => iconOf('gear', { kind: 'armor', region: 'land' }, h))

  function iconSheet() {
    const cols = 8
    const cv = document.createElement('canvas')
    cv.width = ICON * cols
    cv.height = ICON * Math.ceil(iconDraws.length / cols)
    const c = cv.getContext('2d')
    iconDraws.forEach((draw, i) => {
      c.save()
      c.translate((i % cols) * ICON, Math.floor(i / cols) * ICON)
      draw(c)
      c.restore()
    })
    return { dataUrl: cv.toDataURL('image/png'), frameW: ICON, frameH: ICON, anchorY: 0, count: iconDraws.length }
  }

  // ---------------------------------------------------------------- 背景（戰鬥畫面 720 × 210 的比例；角色踩的地面在離下緣 16% 的地方）

  const BG = {}
  function bgCanvas(file, w, h, draw, jpg) {
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    draw(cv.getContext('2d'), w, h)
    BG[file] = jpg ? cv.toDataURL('image/jpeg', 0.9) : cv.toDataURL('image/png')
    return `images/backgrounds/${file}`
  }
  const vgrad = (c, y0, y1, stops) => {
    const g = c.createLinearGradient(0, y0, 0, y1)
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s))
    return g
  }
  const blob = (c, x, y, rx, ry, color) => {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
  }
  const cloud = (c, x, y, s) => {
    blob(c, x, y, 70 * s, 22 * s, '#ffffff')
    blob(c, x - 34 * s, y - 10 * s, 34 * s, 24 * s, '#ffffff')
    blob(c, x + 22 * s, y - 18 * s, 42 * s, 30 * s, '#ffffff')
  }
  // 草地：上緣一條深一點的線，再撒幾叢小草
  const lawn = (c, w, top, bottom, seed) => {
    c.fillStyle = vgrad(c, top, bottom, ['#8cc860', '#6a9e40'])
    c.fillRect(0, top, w, bottom - top)
    c.fillStyle = '#5d8a3a'
    c.fillRect(0, top, w, 5)
    c.strokeStyle = '#4f7a30'
    c.lineWidth = 3
    for (let i = 0; i < 40; i++) {
      const x = ((i * 97 + seed) % w)
      const y = top + 18 + ((i * 53) % Math.max(1, bottom - top - 26))
      c.beginPath()
      c.moveTo(x - 6, y); c.lineTo(x - 9, y - 10)
      c.moveTo(x, y); c.lineTo(x, y - 13)
      c.moveTo(x + 6, y); c.lineTo(x + 9, y - 10)
      c.stroke()
    }
  }

  // 地圖預設：藍天、白雲、樹叢和木頭圍籬，2 倍大剛好是戰鬥畫面的比例，不用框（只寫路徑、JPG）
  const yardBg = bgCanvas('backyard.jpg', 1440, 420, (c, w, h) => {
    const ground = Math.round(h * 0.84)
    c.fillStyle = vgrad(c, 0, ground, ['#8fd0f5', '#e6f6ff'])
    c.fillRect(0, 0, w, ground)
    blob(c, 1290, 70, 42, 42, '#fff2b0')
    for (const [x, y, s] of [[200, 80, 1], [640, 56, 1.3], [1050, 100, 0.9]]) cloud(c, x, y, s)
    for (let x = -40; x < w + 80; x += 130) blob(c, x, ground - 120, 90, 60 + ((x * 7) % 30), x % 260 ? '#7fb85a' : '#6fa84c')
    // 圍籬：一片一片尖頭的木板，兩條橫木
    const top = ground - 150
    c.fillStyle = '#b8864f'
    c.fillRect(0, top + 40, w, 16)
    c.fillRect(0, ground - 50, w, 16)
    for (let x = 6; x < w; x += 48) {
      c.fillStyle = '#d9a86a'
      c.beginPath()
      c.moveTo(x, ground); c.lineTo(x, top + 14); c.lineTo(x + 19, top); c.lineTo(x + 38, top + 14); c.lineTo(x + 38, ground)
      c.closePath()
      c.fill()
      c.fillStyle = '#c4935a'
      c.fillRect(x + 30, top + 14, 8, ground - top - 14)
    }
    lawn(c, w, ground, h, 11)
    for (const [x, col] of [[160, '#f06c8a'], [420, '#f6d04a'], [880, '#ffffff'], [1230, '#c98af0']]) {
      for (let k = 0; k < 3; k++) blob(c, x + k * 22, ground - 6 - (k % 2) * 10, 9, 9, col)
    }
  }, true)

  // 水池：比戰鬥畫面大的一張圖（1200 × 720），用 crop 框中間偏下那一塊；腳踩在池邊的石頭上
  const POND_CROP = [60, 255, 1080, 315] // 1080:315 = 720:210，地面在 255 + 315 × 84% ≈ 520
  const pondBg = bgCanvas('pond.png', 1200, 720, (c, w, h) => {
    const bank = 520
    const water = 400
    c.fillStyle = vgrad(c, 0, water, ['#7cc4ee', '#dff3ff'])
    c.fillRect(0, 0, w, water)
    for (const [x, y, s] of [[300, 300, 0.8], [760, 120, 1.2], [960, 320, 0.7]]) cloud(c, x, y, s) // 中間那朵在框外面
    for (let x = -20; x < w + 60; x += 110) blob(c, x, water - 14, 76, 34, x % 220 ? '#79b257' : '#6aa04b')
    c.fillStyle = vgrad(c, water, bank, ['#5fb0d6', '#3d86b0'])
    c.fillRect(0, water, w, bank - water)
    c.strokeStyle = 'rgba(255,255,255,0.55)'
    c.lineWidth = 3
    for (let i = 0; i < 14; i++) {
      const x = (i * 173) % w
      const y = water + 20 + ((i * 41) % (bank - water - 40))
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 46, y); c.stroke()
    }
    for (const [x, y] of [[240, 440], [560, 478], [900, 430]]) {
      blob(c, x, y, 34, 12, '#4f9a3a')
      blob(c, x + 10, y - 6, 8, 8, '#f6a8c8')
    }
    // 蘆葦
    c.strokeStyle = '#4f7a30'
    c.lineWidth = 4
    for (const x of [60, 84, 1110, 1136, 1160]) {
      c.beginPath(); c.moveTo(x, bank); c.lineTo(x + 6, bank - 120); c.stroke()
      blob(c, x + 6, bank - 120, 6, 18, '#8a5a2e')
    }
    // 池邊的石頭，下面是土
    c.fillStyle = vgrad(c, bank, h, ['#a89880', '#7a6a55'])
    c.fillRect(0, bank, w, h - bank)
    for (let x = 0; x < w; x += 70) blob(c, x + 30, bank + 4, 40, 14, x % 140 ? '#c2b49a' : '#b3a588')
  })

  // 屋頂和雲端：1440 × 840，上下各是一個戰鬥畫面。下半張傍晚的屋瓦（第 5 層只寫路徑），上半張腳踩在雲上（第 6 層框上半張）
  const roofBg = bgCanvas('roof.png', 1440, 840, (c, w, full) => {
    c.fillStyle = vgrad(c, 0, 420 + 353, ['#2a2a5a', '#5a4a8a', '#c87a9a', '#f6b26b'])
    c.fillRect(0, 0, w, 420 + 353)
    for (const [x, y] of [[120, 40], [380, 80], [700, 30], [980, 70], [1300, 50], [560, 120], [240, 200], [1100, 150], [860, 240]]) blob(c, x, y, 3, 3, '#fff6d8')
    // 上半張：雲的地面在 353（420 × 84%），只畫在上半張裡面
    c.save()
    c.beginPath()
    c.rect(0, 0, w, 420)
    c.clip()
    for (let x = -60; x < w + 80; x += 120) blob(c, x, 353 + 30, 90, 46, x % 240 ? '#f4e6f4' : '#ffffff')
    c.fillStyle = '#f4e6f4'
    c.fillRect(0, 353 + 30, w, 420 - 353 - 30)
    c.restore()
    // 下半張：原本的屋頂
    c.translate(0, 420)
    const h = 420
    const ground = Math.round(h * 0.84)
    blob(c, 1180, 210, 60, 60, '#ffd88a')
    // 遠處的屋頂
    c.fillStyle = '#4a3a62'
    for (const [x, rw, rh] of [[0, 300, 90], [260, 220, 130], [520, 340, 80], [900, 260, 120], [1200, 300, 95]]) {
      c.beginPath(); c.moveTo(x, ground); c.lineTo(x + rw / 2, ground - rh); c.lineTo(x + rw, ground); c.closePath(); c.fill()
    }
    c.fillRect(1010, ground - 170, 28, 70) // 煙囪
    // 屋瓦
    c.fillStyle = '#a8503a'
    c.fillRect(0, ground, w, h - ground)
    c.fillStyle = '#7e3a2a'
    c.fillRect(0, ground, w, 5)
    for (let row = 0; row < 3; row++) {
      for (let x = (row % 2) * 30; x < w; x += 60) blob(c, x + 30, ground + 14 + row * 22, 28, 10, row % 2 ? '#b85d44' : '#c0664a')
    }
  })

  // ---------------------------------------------------------------- 拼起來、寫 pack.json

  const sheets = {}
  const put = (id, folder, made, extra = {}) => {
    sheets[id] = { folder, ...made }
    return { file: `images/${folder}/${id}.png`, frameW: made.frameW, frameH: made.frameH, ...(made.anchorY ? { anchorY: made.anchorY } : {}), ...extra }
  }
  const packSheets = {
    bear: put('bear', 'characters', makeSheet(bearFrames, 8)),
    crab: put('crab', 'characters', makeSheet(crabFrames, 9)),
    bird: put('bird', 'characters', makeSheet(birdFrames, 7)),
    salmon: put('salmon', 'characters', makeSheet(fishFrames, 7), { faceLeft: true }),
  }
  LAYERS.forEach((L, li) => {
    packSheets[`monsters-${li + 1}`] = put(`monsters-${li + 1}`, 'monsters', makeSheet(L.enemies.flatMap((e) => foeFrames(e.art, 90, !!e.attack)), 12))
  })
  packSheets.bosses = put('bosses', 'monsters', makeSheet(LAYERS.flatMap((L) => foeFrames(L.boss.art, 110, true)), 15))
  packSheets.icons = put('icons', 'items', iconSheet())

  const run = (sheet, from, count, more = {}) => ({ sheet, from, count, ...more })
  const icon = (frame) => ({ sheet: 'icons', frame })
  const foeAnims = (sheet, base, boss) => ({
    idle: run(sheet, base, 4, { fps: 4 }),
    walk: run(sheet, base + 4, 4, { fps: 8 }),
    hit: run(sheet, base + 8, 1),
    die: run(sheet, base + 9, 3, { fps: 6 }),
    ...(boss ? { attack: run(sheet, base + 12, 3, { delays: [200, 260, 200] }) } : {}),
  })

  const pack = {
    format: 1,
    id: 'example',
    name: '範例造型包',
    author: 'Pawformance',
    sheets: packSheets,
    maps: [{
      id: 'backyard',
      name: '後院',
      base: 'land',
      intro: '範例造型包的地圖：從草地出發，經過花圃、水池、倉庫、屋頂，最後到雲端。照著它的寫法就能做自己的地圖。',
      colors: ['#bfe3a0', '#f4fbe9', '#7fb04a'],
      background: yardBg, // 地圖預設的背景；第 3、5 層另外換
      series: '後院徽章',
      materials: { common: { name: '小石子', icon: icon(matCommon) }, rare: { name: '風之石', icon: icon(matRare) } },
      accNames: ['草地徽章', '花朵徽章', '水滴徽章', '齒輪徽章', '星星徽章'],
      accIcons: accIcons.map(icon),
      layers: LAYERS.map((L, li) => ({
        name: L.name,
        enemies: L.enemies.map((e, ei) => ({
          id: e.id, name: e.name, fact: e.fact,
          ...(e.scale ? { scale: e.scale } : {}),
          // 每隻 12 格，有攻擊的多 3 格
          anims: foeAnims(`monsters-${li + 1}`, L.enemies.slice(0, ei).reduce((n, x) => n + (x.attack ? 15 : 12), 0), !!e.attack),
        })),
        boss: { id: L.boss.id, name: L.boss.name, fact: L.boss.fact, scale: 1.4, anims: foeAnims('bosses', li * 15, true) },
        treasures: L.treasures.map((t, ti) => ({ id: t.id, name: t.name, fact: t.fact, icon: icon(layerIcons[li].treasures[ti]), ...(t.rarity ? { rarity: t.rarity } : {}) })),
        ...(L.hard ? { hard: { id: L.hard.id, name: L.hard.name, fact: L.hard.fact, icon: icon(layerIcons[li].hard) } } : {}),
        // 水池框一塊用（{ file, crop }）；屋頂和雲端用同一張圖：屋頂只寫路徑（照比例填滿只切上面，看到下半張），雲端框上半張
        ...(li === 2 ? { background: { file: pondBg, crop: POND_CROP } } : {}),
        ...(li === 4 ? { background: roofBg } : {}),
        ...(li === 5 ? { background: { file: roofBg, crop: [0, 0, 1440, 420] } } : {}),
      })),
    }],
    characters: [
      {
        id: 'bear',
        name: '小黑熊',
        map: 'backyard',
        trait: '走路型：有爬牆的圖沒有倒掛，會扒著牆爬、爬上視窗坐著；每個動作都有自己的圖',
        size: packSheets.bear.frameH,
        ap: { str: 4, dex: 1, int: 2, luk: 1 },
        move: 'walk',
        anims: {
          // 好幾個版本：清單裡隨機挑一個（站著每播完一輪換一次）
          idle: [run('bear', 0, 2, { delays: [1600, 150] }), { sheet: 'bear', frames: [2, 0, 3, 0], delays: [700, 300, 700, 300] }],
          walk: run('bear', 4, 6, { fps: 8 }),
          run: run('bear', 10, 6, { fps: 12 }),
          climb: run('bear', 16, 4, { fps: 6 }),
          sit: run('bear', 20, 1),
          sleep: run('bear', 21, 1),
          type: run('bear', 22, 2, { fps: 6 }),
          held: run('bear', 24, 2, { fps: 6 }),
          fall: run('bear', 26, 2, { fps: 6 }),
          attack: [run('bear', 28, 3, { delays: [160, 220, 180] }), run('bear', 31, 2, { delays: [160, 260] })],
          hit: run('bear', 33, 2, { fps: 8 }),
          startle: run('bear', 35, 2, { delays: [160, 240] }),
          dizzy: run('bear', 37, 8, { fps: 10 }),
          faint: run('bear', 45, 2, { delays: [900, 900] }),
          pounce: run('bear', 47, 2, { delays: [220, 320] }),
        },
        weapon: { names: ['木棒', '石頭棒', '鐵棒', '銀棒', '金棒'], icons: bearWeapon.map(icon), sig: 'atkP' },
        armor: { names: ['草帽', '木盾', '鐵盾', '銀盾', '金盾'], icons: bearArmor.map(icon), main: 'def', sig: 'hpP' },
      },
      {
        id: 'crab',
        name: '小螃蟹',
        map: 'backyard',
        trait: '走路型：有爬牆也有倒掛，沿著螢幕四周爬、倒掛在天花板上',
        size: packSheets.crab.frameH,
        ap: { str: 3, dex: 1, int: 3, luk: 1 },
        anims: {
          idle: run('crab', 0, 2, { delays: [1800, 150] }),
          walk: run('crab', 2, 6, { fps: 10 }),
          climb: run('crab', 2, 6, { fps: 10 }), // 同樣的格子可以給好幾個動作用
          hang: run('crab', 2, 6, { fps: 10 }),
          sleep: run('crab', 8, 1),
          type: run('crab', 9, 2, { fps: 8 }),
          held: run('crab', 11, 2, { fps: 10 }),
          attack: run('crab', 13, 3, { delays: [140, 240, 160] }),
          hit: run('crab', 16, 1),
        },
        weapon: { sig: 'crit' }, // 名字、圖示沒給就用預設的
      },
      {
        id: 'bird',
        name: '小鳥',
        map: 'backyard',
        trait: '飛行型：有 fly 的圖就會飛，起飛、降落也有自己的圖',
        size: packSheets.bird.frameH,
        ap: { str: 1, dex: 4, int: 1, luk: 2 },
        anims: {
          idle: run('bird', 0, 2, { delays: [1500, 150] }),
          walk: run('bird', 2, 4, { fps: 8 }),
          fly: run('bird', 6, 4, { fps: 10 }),
          takeoff: run('bird', 10, 2, { delays: [150, 150] }),
          land: run('bird', 12, 2, { delays: [150, 200] }),
          sleep: run('bird', 14, 1),
          held: run('bird', 15, 2, { fps: 10 }),
          attack: run('bird', 17, 3, { delays: [120, 90, 260] }), // 每一格停的時間不一樣
          hit: run('bird', 20, 1),
        },
        weapon: { sig: 'spdP' },
      },
      {
        id: 'salmon',
        name: '小鮭魚',
        map: 'backyard',
        trait: '游泳型：一直待在水裡（aquatic），有 leap 的圖會跳出水面；圖是面向左畫的（faceLeft）',
        size: packSheets.salmon.frameH,
        ap: { str: 2, dex: 3, int: 1, luk: 2 },
        move: 'swim',
        aquatic: true,
        anims: {
          idle: run('salmon', 0, 6, { fps: 4 }),
          walk: run('salmon', 0, 6, { fps: 6 }), // 一定要有 walk：魚沒有走路的圖，用游的格子
          swim: run('salmon', 0, 6, { fps: 10 }),
          leap: run('salmon', 6, 2, { fps: 10 }),
          held: run('salmon', 8, 2, { fps: 6 }),
          attack: run('salmon', 10, 2, { delays: [150, 250] }),
          hit: run('salmon', 12, 1),
        },
        armor: { main: 'hp' },
      },
    ],
  }
  return { sheets, pack, backgrounds: BG }
})()
