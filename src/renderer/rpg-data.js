'use strict'

/**
 * 冒險模式的遊戲資料（企劃見 docs/rpg.md）：吉祥物的成長方向、三張地圖每一層的敵人和收藏品、
 * 裝備名稱、材料、天賦。主程序（require）和冒險視窗（<script>，掛在 window.RpgData）共用這一份。
 *
 * 小知識的文字照 docs/rpg.md 查證過的版本，要改字先改企劃書。
 * art 是 rpg-art.js 怎麼畫：shape 是畫法，c 是兩個主要顏色，v 是同一種畫法的變化（例如長尾巴的羽毛）。
 */
;(function (root, factory) {
  const data = factory()
  if (typeof module === 'object' && module.exports) module.exports = data
  else root.RpgData = data
})(typeof window !== 'undefined' ? window : globalThis, function () {
  // ---------------------------------------------------------------- 稀有度

  const RARITIES = [
    { id: 0, key: 'common', name: '普通', color: '#c9ccd3' },
    { id: 1, key: 'rare', name: '稀有', color: '#5aa7ff' },
    { id: 2, key: 'epic', name: '史詩', color: '#b57bff' },
    { id: 3, key: 'legend', name: '傳說', color: '#ffc23d' },
  ]

  // ---------------------------------------------------------------- 數值

  /** 每種數值的名字、顯示方式。pct 是百分比顯示，flat 是一般數字。 */
  const STATS = {
    atk: { name: '攻擊', unit: '' },
    def: { name: '防禦', unit: '' },
    hp: { name: '體力', unit: '' },
    spd: { name: '速度', unit: '' },
    atkP: { name: '攻擊', unit: '%' },
    defP: { name: '防禦', unit: '%' },
    hpP: { name: '體力', unit: '%' },
    spdP: { name: '速度', unit: '%' },
    crit: { name: '爆擊率', unit: '%' },
    critDmg: { name: '爆擊傷害', unit: '%' },
    eva: { name: '閃避', unit: '%' },
    dig: { name: '挖掘速度', unit: '%' },
    luck: { name: '幸運', unit: '%' },
    regen: { name: '體力回復', unit: '%' },
  }

  // ---------------------------------------------------------------- 地區

  const REGIONS = {
    sky: {
      id: 'sky',
      name: '天空',
      verb: '撿到',
      intro: '從田野往上飛，一路到候鳥遷徙的高空。',
      mascots: ['bird', 'spoonbill'],
      series: '風之羽飾',
      seriesStats: ['spdP', 'eva', 'crit'],
      accNames: ['微風羽飾', '晴空羽飾', '雲海羽飾', '雷鳴羽飾', '極光羽飾'],
      materials: { common: { id: 'down', name: '羽絨' }, rare: { id: 'windgem', name: '風晶' } },
      resonance: 'spdP', // 地區共鳴加哪一種
      talents: [
        { id: 'gale', name: '疾風', stat: 'spdP', per: 3 },
        { id: 'hawk', name: '鷹眼', stat: 'crit', per: 1 },
        { id: 'glide', name: '乘風', stat: 'eva', per: 1 },
      ],
      title: '天空收藏家',
    },
    land: {
      id: 'land',
      name: '大地',
      verb: '挖到',
      intro: '從地面的田野一路往下挖，到礦坑和化石層。',
      mascots: ['crab', 'bear', 'pangolin'],
      series: '礦石護符',
      seriesStats: ['defP', 'hpP', 'dig'],
      accNames: ['砂岩護符', '青石護符', '玉石護符', '黃金護符', '地心護符'],
      materials: { common: { id: 'ore', name: '礦砂' }, rare: { id: 'corestone', name: '地心石' } },
      resonance: 'defP',
      talents: [
        { id: 'shell', name: '硬殼', stat: 'defP', per: 3 },
        { id: 'sturdy', name: '厚實', stat: 'hpP', per: 3 },
        // 2026-12-04 原本是「掘土」（挖掘 +3），換成攻擊：大地本來完全沒有加攻擊的天賦，轉生後打頭目比天空、水域慢很多
        { id: 'claw', name: '利爪', stat: 'atkP', per: 3 },
      ],
      title: '大地收藏家',
    },
    water: {
      id: 'water',
      name: '水域',
      verb: '撈到',
      intro: '從高山溪流順著河往下，經過河口、淺海、珊瑚礁，最後到黑潮和深海。',
      mascots: ['turtle', 'salmon', 'dolphin'],
      series: '海洋貝飾',
      seriesStats: ['luck', 'critDmg', 'regen'],
      accNames: ['小貝殼墜飾', '海螺墜飾', '珊瑚墜飾', '珍珠墜飾', '黑潮墜飾'],
      materials: { common: { id: 'shellsand', name: '貝砂' }, rare: { id: 'pearl', name: '珍珠' } },
      resonance: 'luck',
      talents: [
        { id: 'tide', name: '潮汐', stat: 'regen', per: 5 },
        { id: 'pearl', name: '珍珠運', stat: 'luck', per: 2 },
        { id: 'wave', name: '浪擊', stat: 'critDmg', per: 5 },
      ],
      title: '水域收藏家',
    },
  }

  const REGION_ORDER = ['sky', 'land', 'water']

  // ---------------------------------------------------------------- 吉祥物

  /**
   * 成長方向：stars 是企劃書表格的 ★ 數（1～3），dig 同時決定挖掘速度和幸運。
   * weapon / armor 是專屬裝備每一層的名字（第 1 層到第 5 層），sig 是專屬裝備固定多給的數值。
   */
  const MASCOTS = {
    crab: {
      name: '螃蟹', region: 'land', trait: '螯夾起來很痛，爆擊高',
      stars: { atk: 2, def: 3, hp: 2, spd: 1, crit: 3, dig: 1 },
      weapon: { names: ['木枝小螯套', '礁石大螯', '鋼鐵大螯', '珊瑚雙螯', '深淵巨螯'], sig: 'crit' },
      armor: { names: ['細沙甲殼', '礁岩甲殼', '珍珠紋甲殼', '黑曜甲殼', '深海王者甲殼'], main: 'def' },
    },
    bear: {
      name: '台灣黑熊', region: 'land', trait: '力氣最大、最耐打',
      stars: { atk: 3, def: 2, hp: 3, spd: 1, crit: 1, dig: 1 },
      weapon: { names: ['小樹枝爪套', '爬樹利爪', '樟木熊掌', '玉山熊爪', '月光巨掌'], sig: 'atkP' },
      armor: { names: ['落葉圍巾', '月牙圍巾', '箭竹斗篷', '雲杉毛衣', '玉山雪披風'], main: 'hp' },
    },
    pangolin: {
      name: '台灣穿山甲', region: 'land', trait: '鱗片很硬，是挖洞專家',
      stars: { atk: 1, def: 3, hp: 2, spd: 1, crit: 2, dig: 3 },
      weapon: { names: ['挖土小鏟爪', '挖洞鏟爪', '鑽石鏟爪', '岩盤破碎爪', '地心鑽爪'], sig: 'dig' },
      armor: { names: ['新生鱗片衣', '鱗片鎧甲', '銅鱗鎧甲', '鐵鱗鎧甲', '黃金鱗片鎧'], main: 'def' },
    },
    bird: {
      name: '小鳥', region: 'sky', trait: '最快、最會閃',
      stars: { atk: 2, def: 1, hp: 1, spd: 3, crit: 2, dig: 2 },
      weapon: { names: ['嫩葉羽冠', '疾風羽冠', '雷雲羽冠', '彩虹羽冠', '鳳凰羽冠'], sig: 'spdP' },
      armor: { names: ['鳳梨小背包', '果乾小背包', '芒果小背包', '荔枝小背包', '黃金鳳梨背包'], main: 'hp', sig: 'luck' },
    },
    spoonbill: {
      name: '黑面琵鷺', region: 'sky', trait: '用嘴在水裡掃來掃去找食物，幸運最高',
      stars: { atk: 2, def: 2, hp: 2, spd: 2, crit: 1, dig: 3 },
      weapon: { names: ['竹片嘴套', '琵琶嘴套', '銀湯匙嘴套', '星光湯匙嘴套', '黑面王者嘴套'], sig: 'luck' },
      armor: { names: ['溼地領巾', '候鳥領巾', '曾文溪領巾', '季風領巾', '遠洋航道領巾'], main: 'hp', sig: 'spdP' },
    },
    turtle: {
      name: '綠蠵龜', region: 'water', trait: '殼最硬、最慢',
      stars: { atk: 1, def: 3, hp: 3, spd: 1, crit: 1, dig: 2 },
      weapon: { names: ['小海草項鍊', '海草項鍊', '珊瑚項鍊', '浪花項鍊', '望安守護項鍊'], sig: 'regen' },
      armor: { names: ['小龜殼', '千年龜殼', '礁岩龜殼', '黑潮龜殼', '萬年玄龜殼'], main: 'def', sig: 'hpP' },
    },
    salmon: {
      name: '櫻花鉤吻鮭', region: 'water', trait: '逆流而上的爆發力',
      stars: { atk: 2, def: 1, hp: 1, spd: 3, crit: 3, dig: 1 },
      weapon: { names: ['溪石鰭飾', '櫻花鰭飾', '冰晶鰭飾', '雪山鰭飾', '七家灣王者鰭'], sig: 'crit' },
      armor: { names: ['苔蘚鱗衣', '冰河鱗衣', '櫻吹雪鱗衣', '霜月鱗衣', '國寶鱗衣'], main: 'hp', sig: 'eva' },
    },
    dolphin: {
      name: '台灣白海豚', region: 'water', trait: '回聲定位找東西最準',
      stars: { atk: 2, def: 2, hp: 2, spd: 2, crit: 2, dig: 3 },
      weapon: { names: ['回聲小頭帶', '聲納頭帶', '浪花頭帶', '珍珠聲納頭帶', '黑潮聲納頭帶'], sig: 'dig' },
      armor: { names: ['小粉泡泡', '粉紅泡泡', '彩虹泡泡', '珍珠泡泡', '夕陽泡泡'], main: 'hp', sig: 'critDmg' },
    },
  }

  const MASCOT_ORDER = ['bird', 'spoonbill', 'crab', 'bear', 'pangolin', 'turtle', 'salmon', 'dolphin']

  // ---------------------------------------------------------------- 地圖

  // 每一層：name、levels（建議等級）、enemies（3 種一般敵人）、boss、treasures（普通、稀有、史詩、傳說各一）
  const e = (id, name, fact, shape, c, v) => ({ id, name, fact, art: { shape, c, v } })
  const t = (id, name, fact, shape, c, v) => ({ id, name, fact, art: { shape, c, v } })

  const MAPS = {
    sky: [
      {
        name: '田野與溼地',
        enemies: [
          e('myna', '白尾八哥', '外來種，嘴是黃色的；現在台灣野外的八哥，原生的冠八哥（嘴是象牙白）大約只剩 5%', 'bird', ['#2f2f38', '#f2c641'], 'crest'),
          e('ibis', '埃及聖䴉', '1984 年在關渡第一次在野外看到，推測是從私人動物園逃出去的；會搶鷺鷥的巢位、吃牠們的蛋和雛鳥，經過大規模移除，現在已經接近清零', 'bird', ['#f4f1ea', '#26262c'], 'ibis'),
          e('kite-bag', '飄走的塑膠袋', '被風吹到田裡、溼地，鳥會被纏住或誤吃', 'windbag', ['#eef4f7', '#9fb6c2']),
        ],
        boss: e('mistnet', '非法鳥網', '有人在田邊架細網抓鳥，候鳥和保育鳥類常常被困住', 'mistnet', ['#5b6470', '#a9b1ba']),
        treasures: [
          t('rice', '稻穗', '台灣的稻子一年可以種兩期：一期稻冬末插秧、初夏收成，二期稻夏天插秧、秋天收成', 'grain', ['#e8c35a', '#9a7b2a']),
          t('egret-plume', '黃頭鷺的繁殖羽', '繁殖期頭頸變成橘黃色，常跟在耕耘機、牛後面吃被翻出來的蟲', 'feather', ['#f6a53b', '#fff3dc'], 'plume'),
          t('band', '黑面琵鷺的研究腳環', '研究人員幫牠們套腳環，追蹤每年從北方飛來台灣度冬的路線', 'ring', ['#3a8fd8', '#ffffff']),
          t('jacana', '水雉的長尾羽', '「凌波仙子」，住在台南官田的菱角田；高鐵規劃經過牠們的棲地，所以另外租地做了水雉復育區，現在水雉已經超過一千隻', 'feather', ['#2a2a2e', '#f2f0e6'], 'long'),
        ],
        hard: t('grass-owl', '草鴞的羽毛', '外號「猴面鷹」，住在南部的草生地，全台大約只剩三百多隻，是一級保育類；吃到中毒老鼠的草鴞也會跟著中毒，所以政府停止補助滅鼠藥', 'feather', ['#d8b47a', '#6b4a2e'], 'owl'), // 困難以上才挖得到
      },
      {
        name: '城市天際線',
        enemies: [
          e('starling', '黑領椋鳥', '外來種，這十幾年在台灣越來越多，跟原生鳥類搶食物和地盤', 'bird', ['#f2efe8', '#1e1e22'], 'collar'),
          e('shama', '白腰鵲鴝', '很會唱歌的寵物鳥，逃到野外後，2011 到 2021 年數量成長了九十倍以上', 'bird', ['#1d1f2a', '#d0702e'], 'tail'),
          e('glass', '玻璃帷幕', '鳥看不出玻璃，會直接撞上去；貼防撞貼紙能救很多鳥', 'glass', ['#9fd4ee', '#e6f6ff']),
        ],
        boss: e('lighttower', '光害巨塔', '夜晚的強光會讓遷徙的候鳥迷路、繞著燈打轉', 'tower', ['#4a4f63', '#ffe680']),
        treasures: [
          t('sparrow', '樹麻雀的羽毛', '城市裡最常見的鳥，臉頰上有一塊黑斑', 'feather', ['#8a5a35', '#d8c2a2'], 'short'),
          t('night-heron', '黑冠麻鷺的羽毛', '外號「大笨鳥」，常在公園草地上一動也不動地等蚯蚓', 'feather', ['#7b5a3e', '#c9a77f'], 'dots'),
          t('goshawk', '鳳頭蒼鷹的羽毛', '會在台北市區公園築巢的猛禽', 'feather', ['#6b6b6f', '#e9e3d6'], 'stripe'),
          t('scops-owl', '領角鴞的羽毛', '住在校園、公園大樹上的貓頭鷹，晚上隔一陣子就「嗚—」地叫一聲；城市裡樹洞不夠，有時還會住進通風管', 'feather', ['#9b8366', '#e5d6bd'], 'owl'),
        ],
        hard: t('black-kite', '黑鳶的羽毛', '1992 年全台不到 200 隻，劇毒農藥加保扶禁用之後慢慢回來，2025 年冬天數到 1,033 隻；基隆港是最容易近距離看到老鷹的地方', 'feather', ['#6b4a32', '#c9a77a'], 'fork'), // 困難以上才挖得到
      },
      {
        name: '山林樹冠',
        enemies: [
          e('common-myna', '家八哥', '另一種外來八哥，跟白尾八哥一起搶原生鳥的地盤', 'bird', ['#5a3d2b', '#f2c641'], 'mask'),
          e('mikania', '小花蔓澤蘭', '外號「綠癌」的外來藤蔓，長得很快，會整片蓋住樹冠讓樹照不到陽光', 'vine', ['#6dbb4a', '#f4f4e0']),
          e('hiker-trash', '登山客的垃圾', '留在山上的垃圾會被野生動物誤吃', 'trash', ['#d94a3e', '#f2f2f2'], 'can'),
        ],
        boss: e('green-cancer', '綠癌巨藤', '長到整座山坡都是的小花蔓澤蘭', 'vine', ['#3f8f32', '#e9f3d0'], 'big'),
        treasures: [
          t('goldenrain', '台灣欒樹的蒴果', '秋天樹上掛滿紅色的「小燈籠」，一棵樹會從黃花變紅果再變褐色', 'lantern', ['#e4625a', '#f2b36b']),
          t('crow-pupa', '閃亮的紫斑蝶蛹', '紫斑蝶的蛹像金屬一樣發亮；每年春天成群北返，飛越國道 3 號林內段時，高速公路會封閉外側車道讓牠們過', 'pupa', ['#d9d4cb', '#9b7fd1']),
          t('magpie', '台灣藍鵲的尾羽', '台灣特有種，長長的藍尾巴，2007 年民間票選國鳥得到第一名', 'feather', ['#2f63c8', '#ffffff'], 'long'),
          t('mikado', '帝雉的尾羽', '正式名字是黑長尾雉，台灣特有種，印在千元鈔票的背面', 'feather', ['#2a3550', '#ffffff'], 'longstripe'),
        ],
        hard: t('pitta', '八色鳥的羽毛', '「森林精靈」，每年四到九月從東南亞飛來台灣繁殖，雲林湖本村是最重要的繁殖地之一；全世界不到一萬隻', 'feather', ['#3fa34d', '#4aa3df'], 'tri'), // 困難以上才挖得到
      },
      {
        name: '雲層與猛禽過境',
        enemies: [
          e('balloon', '空飄氣球', '飛走的氣球最後掉進海裡、山裡，被動物誤吃', 'balloon', ['#f06c8a', '#ffffff']),
          e('acid-cloud', '酸雨雲', '空氣汙染溶進雨水，傷害森林', 'cloud', ['#8f9aa5', '#9fe0a0'], 'rain'),
          e('smog', 'PM2.5 霾', '細懸浮微粒讓天空灰濛濛，人和動物都會吸進去', 'cloud', ['#a59a8a', '#6f645a'], 'smog'),
        ],
        boss: e('typhoon', '颱風', '台灣夏秋最強的自然考驗（頭目裡唯一的自然現象）', 'typhoon', ['#6fa6d6', '#e8f3ff']),
        treasures: [
          t('mist', '雲霧水滴', '台灣的山常年起霧，霧裡的水氣養活了整片檜木林', 'drop', ['#9fd8f0', '#e6f8ff']),
          t('sparrowhawk', '赤腹鷹的羽毛', '每年九月起，幾十萬隻從恆春半島上空過境南飛', 'feather', ['#9aa3ad', '#f0c9a8'], 'tip'),
          t('buzzard', '灰面鵟鷹的羽毛', '外號「國慶鳥」，十月十日前後成群飛到墾丁', 'feather', ['#8a6748', '#efe3d2'], 'stripe'),
          t('black-eagle', '林鵰的羽毛', '台灣最大的森林猛禽之一，翅膀張開可達一百八十公分', 'feather', ['#2b2a2a', '#77736e'], 'big'),
        ],
        hard: t('hawk-eagle', '熊鷹的尾羽', '排灣族、魯凱族只有頭目、貴族和英勇的戰士能戴熊鷹羽毛；飛羽上的斑紋像百步蛇的三角紋，被當成百步蛇的化身', 'feather', ['#5a4636', '#f0e8d8'], 'chevron'), // 困難以上才挖得到
      },
      {
        name: '候鳥的高空航道',
        enemies: [
          e('ghg', '溫室氣體', '讓地球越來越熱，候鳥的時程跟著亂掉', 'ghgcloud', ['#7b8a7a', '#c9d6c0']),
          e('heatwave', '熱浪', '越來越常出現的極端高溫', 'heat', ['#ff8a3d', '#ffd23d']),
          e('mp-cloud', '塑膠微粒雲', '2023 年日本科學家在富士山頂的雲裡找到塑膠微粒', 'cloud', ['#c7cde0', '#ff7aa8'], 'dots'),
        ],
        boss: e('climate', '氣候變遷巨雲', '這張地圖最後的大魔王', 'cloud', ['#5b5f73', '#ff6a3d'], 'big'),
        treasures: [
          t('ice', '高空冰晶', '雲飄到很高的地方，水氣就結成小冰晶', 'snow', ['#bfe8ff', '#ffffff']),
          t('swallow', '家燕的羽毛', '每年三、四月從東南亞飛回台灣，在屋簷、橋下用泥巴築巢，夏末秋初再飛回南方過冬', 'feather', ['#1f2f5a', '#c0523a'], 'streamer'),
          t('tracker', '黑面琵鷺的衛星發報器', '背在身上的小發報器，讓研究人員知道牠們每天飛到哪裡', 'tracker', ['#3a3f4a', '#7be37a']),
          t('godwit', '斑尾鷸的羽毛', '2022 年一隻才五個月大的斑尾鷸從阿拉斯加不停飛了 11 天、13,560 公里到澳洲；台灣的海邊偶爾也看得到牠', 'feather', ['#b08a5a', '#efe2cc'], 'speckle'),
        ],
        hard: t('crested-tern', '神話之鳥的羽毛', '黑嘴端鳳頭燕鷗消失了 60 年、一度以為絕種，2000 年在馬祖被重新拍到；全世界大約只剩一百隻，研究人員在島上放假鳥、播叫聲吸引牠們來繁殖', 'feather', ['#f4f4f0', '#1c1c1c'], 'tip'), // 困難以上才挖得到
      },
    ],

    land: [
      {
        name: '田野與草地',
        enemies: [
          e('fire-ant', '紅火蟻', '2003 年在桃園、嘉義發現的外來種，被叮到又痛又癢，會傷害小動物', 'ant', ['#c8442f', '#7a2416']),
          e('apple-snail', '福壽螺', '1979 年前後引進來養殖食用，賣不好被丟到野外，結果到處啃稻子的秧苗', 'snail', ['#8b6a3a', '#f08cb0'], 'eggs'),
          e('giant-snail', '非洲大蝸牛', '外來種，啃食農作物', 'snail', ['#7a4f2a', '#e8d6b0'], 'stripe'),
        ],
        boss: e('ant-queen', '紅火蟻蟻后', '多蟻后型的一窩有好幾隻蟻后；防治時用餌劑，讓工蟻把藥搬回巢裡餵給蟻后，才能整窩清掉', 'ant', ['#b5321f', '#ffd23d'], 'queen'),
        treasures: [
          t('sweet-potato', '地瓜', '台灣的形狀像地瓜，台灣人也常自稱「番薯仔」', 'potato', ['#b8506a', '#f2c46a']),
          t('cicada', '蟬蛻', '蟬的幼蟲在地底住好幾年，爬出來脫掉的殼', 'cicada', ['#c99a5a', '#8a5f2e']),
          t('antlion', '蟻獅的漏斗', '沙地上的小漏斗是蟻獅挖的陷阱，螞蟻滑下去就被抓住；牠長大會變成像豆娘的蟻蛉', 'pit', ['#e2c99a', '#8a6a3e']),
          t('clover', '四片葉的幸運草', '四葉幸運草通常是白花三葉草（車軸草）的變異，大約一萬棵才有一棵；路邊常見的酢漿草葉子是三片愛心形的', 'clover', ['#5fbf4a', '#f4f1e8']),
        ],
        hard: t('leopard-cat', '石虎的腳印', '台灣唯一現存的原生貓科動物，只剩苗栗、台中、南投、彰化一帶的幾百隻；過馬路被車撞是牠們很大的威脅', 'paw', ['#e8d6b0', '#5a4632'], 'cat'), // 困難以上才挖得到
      },
      {
        name: '低海拔森林',
        enemies: [
          e('tree-frog', '斑腿樹蛙', '2006 年在彰化田尾發現，可能是跟著盆栽來的；一次產近千顆卵，跟原生的布氏樹蛙搶地盤', 'frog', ['#b59a6a', '#6b5434'], 'tree'),
          e('anole', '沙氏變色蜥', '在嘉義三界埔、花蓮擴散的外來蜥蜴，跟原生的小蜥蜴搶地盤', 'anole', ['#9a7b52', '#e3c08a']),
          e('litter', '亂丟的垃圾', '動物會鑽進塑膠杯、罐子裡卡住', 'trash', ['#f2f2f2', '#3aa0d8'], 'cup'),
        ],
        boss: e('leghold', '捕獸鋏', '非法的獸鋏讓很多台灣黑熊斷掌，屏科大團隊早年繫放的 15 隻黑熊就有一半以上斷掌；動物保護法已經禁止使用、販賣獸鋏', 'trap', ['#7a7f88', '#c0c6cf']),
        treasures: [
          t('acorn', '青剛櫟的果實', '秋冬時台灣黑熊會爬到樹上吃（遊戲裡黑熊吃的就是這個）', 'acorn', ['#8a5a2e', '#c9a35a']),
          t('stag', '鍬形蟲', '台灣的鍬形蟲種類很多，公的有一對大顎', 'beetle', ['#4a2a1a', '#8a5a3a'], 'stag'),
          t('chafer', '台灣長臂金龜', '台灣特有的大型甲蟲，住在原始林裡，前腳特別長，是保育類', 'beetle', ['#3f6a2a', '#c99a3a'], 'arms'),
          t('claw-bark', '黑熊的爪痕樹皮', '台灣黑熊爬樹會在樹幹上留下抓痕，研究人員靠這個知道牠來過', 'bark', ['#7a5a3e', '#3a2a1e']),
        ],
        hard: t('firefly', '黑翅螢的光', '台灣最常見的螢火蟲，佔了九成五；每年三到五月出現在低海拔山區，晚上七、八點最容易看到', 'firefly', ['#f0f060', '#2a2a30']), // 困難以上才挖得到
      },
      {
        name: '竹林與山區',
        enemies: [
          e('iguana', '綠鬣蜥', '被棄養的寵物，在南部大量繁殖，啃食農作物，在田埂、土堤挖洞會挖壞堤防', 'lizard', ['#5fae3c', '#2f6a22'], 'spikes'),
          e('leucaena', '銀合歡', '外來樹種，在恆春半島長成一整片，讓原生植物長不出來', 'tree', ['#7fb04a', '#e9e3b0']),
          e('mountain-trash', '登山垃圾', '被風吹進山谷的塑膠瓶和包裝', 'trash', ['#9fd0e8', '#2f7fc0'], 'bottle'),
        ],
        boss: e('chainsaw', '盜伐的鏈鋸', '「山老鼠」偷砍牛樟、紅檜這些珍貴的老樹', 'saw', ['#f08a24', '#7a7f88']),
        treasures: [
          t('bamboo-shoot', '竹筍', '台灣有很多種竹子，春夏是吃竹筍的季節', 'bamboo', ['#c9b46a', '#7a8a3a']),
          t('aiyu', '愛玉子', '台灣特有的植物，種子加水搓洗就變成愛玉，只靠愛玉小蜂幫忙授粉', 'fig', ['#6a8a3a', '#e8d27a']),
          t('jade', '台灣玉', '花蓮豐田產的閃玉，1970 年代產量曾經是世界第一', 'jade', ['#5fbf8a', '#c8f0d8']),
          t('cypress', '紅檜的毬果', '阿里山的巨木都是紅檜，最老的大約一千五百歲；有些特別粗的其實是好幾棵長在一起的「合併木」', 'cone', ['#9a5a3a', '#6a3a22']),
        ],
        hard: t('pleione', '台灣一葉蘭的花', '一顆假球莖只長一片葉子，所以叫一葉蘭；長在中高海拔霧林帶潮濕的岩壁上，阿里山有一葉蘭自然保留區', 'orchid', ['#f0a6c8', '#5fa04a']), // 困難以上才挖得到
      },
      {
        name: '洞穴與礦坑',
        enemies: [
          e('kaloula', '亞洲錦蛙', '1998 年在高雄林園、鳳山水庫一帶發現的外來蛙；乾季會鑽進土裡躲起來，所以常跟著盆栽、苗木被帶到別的地方', 'kaloula', ['#6b4a2e', '#e6a24a']),
          e('skink', '多線南蜥', '1992 年在高雄發現的外來蜥蜴，一路往北擴散，排擠原生的蜥蜴', 'skink', ['#7a6a4a', '#c9b48a']),
          e('battery', '廢電池', '亂丟的電池會讓重金屬滲進土裡', 'battery', ['#3a3f4a', '#e6c24a']),
        ],
        boss: e('heavy-metal', '重金屬汙泥', '工廠廢水讓土壤和農田受到汙染', 'sludge', ['#5a4a6a', '#9a7fd1']),
        treasures: [
          t('coal', '煤塊', '新北的平溪、猴硐以前是煤礦小鎮，現在猴硐變成了貓村', 'coal', ['#2a2a2e', '#5a5a62']),
          t('sulfur', '硫磺結晶', '清朝時郁永河到北投採硫，寫了《裨海紀遊》', 'crystal', ['#f2e04a', '#fff6a0']),
          t('gold', '金瓜石的金砂', '金瓜石、九份以前是金礦山城，黃金博物館裡有一塊 220 公斤的金磚，曾是金氏世界紀錄最大的金磚', 'gold', ['#f2c641', '#fff0a0']),
          t('hokutolite', '北投石', '世界上唯一用台灣地名命名的礦物，在北投溪裡發現，大約一百三十年才長一公分厚', 'mineral', ['#c9d0b0', '#7a8a6a']),
        ],
        hard: t('blue-gem', '台灣藍寶', '產在台東海岸山脈安山岩裡的藍玉髓，商業名稱叫「台灣藍寶」；本土礦場管制很嚴、產量很少，市面上很多其實是進口的', 'cabochon', ['#3a9ad0', '#cdeefa']), // 困難以上才挖得到
      },
      {
        name: '地底深層與化石層',
        enemies: [
          e('overpump', '超抽的地下水', '抽太多地下水會讓地面慢慢往下沉', 'pump', ['#4a6a8a', '#9fd0e8']),
          e('dumping', '非法傾倒的廢棄物', '有人把工廠廢棄物偷偷倒在山區、農地', 'barrel', ['#6a7a3a', '#e6d23a']),
          e('bad-water', '汙染的地下水', '廢棄物的毒素滲到地下水裡', 'murkydrop', ['#6a7a5a', '#b0c060']),
        ],
        boss: e('subsidence', '地層下陷', '雲林、彰化一帶因為超抽地下水，最嚴重的地方一個月就下沉超過 1 公分', 'hole', ['#6a5a4a', '#3a2e24']),
        treasures: [
          t('mudstone', '月世界的泥岩', '高雄、台南的惡地，下雨就被沖出一條條溝', 'rock', ['#a8a090', '#7a7266'], 'gully'),
          t('croc-fossil', '古鱷魚的化石', '台南左鎮的菜寮溪挖到過台灣長吻鱷的化石，以前台灣也有鱷魚', 'fossil', ['#d8c8a8', '#8a7a5a'], 'croc'),
          t('rhino-fossil', '早坂犀牛的化石', '在台南左鎮發現，證明台灣以前有犀牛', 'fossil', ['#d8c8a8', '#8a7a5a'], 'rhino'),
          t('elephant-tooth', '古菱齒象的臼齒化石', '冰河時期台灣海峽是一片草原，大象走過來；漁民常在澎湖海溝撈到牠們的化石', 'fossil', ['#e2d4b4', '#8a7a5a'], 'tooth'),
        ],
        hard: t('zuojhen-man', '左鎮人的頭骨化石', '1970 年代在菜寮溪撿到，教科書寫是兩、三萬年前的台灣最早人類；2015 年用碳十四重新定年，其實只有大約三千年', 'skull', ['#e0d2b0', '#6a5a40']), // 困難以上才挖得到
      },
    ],

    water: [
      {
        name: '高山溪流',
        enemies: [
          e('pesticide', '農藥與肥料', '上游的高山農場讓溪水變髒、長出太多藻類', 'drop', ['#9ad04a', '#5a7a2a'], 'toxic'),
          e('warm-water', '水溫上升', '櫻花鉤吻鮭只能活在一年到頭都低於 17°C 的溪水裡', 'thermo', ['#e8503a', '#ffffff']),
          e('silt', '混濁的泥沙', '山坡開發讓泥沙沖進溪裡，蓋住魚產卵的地方', 'mud', ['#a8865a', '#7a5a3a']),
        ],
        boss: e('check-dam', '攔沙壩', '擋住鮭魚往上游的路，還讓河床變高、水流變慢、水溫上升；七家灣溪已經拆掉了一號壩', 'dam', ['#9aa0a8', '#6a7078']),
        treasures: [
          t('pebble', '圓滾滾的溪石', '被溪水磨了很久才變得這麼圓', 'rock', ['#9aa5b0', '#c9d2da'], 'round'),
          t('stonefly', '石蠅的幼蟲殼', '只住在很乾淨的水裡，看到牠就知道水質好', 'larva', ['#8a7a5a', '#c9b48a']),
          t('salmon-scale', '櫻花鉤吻鮭的鱗片', '冰河時期留下來、困在七家灣溪的國寶魚', 'scale', ['#e8b0c0', '#f8e6ee']),
          t('cirque-stone', '雪山圈谷的冰河石', '調查確認雪山的一號圈谷是冰河時期冰河刮出來的，台灣也有過冰河', 'rock', ['#b8c8d8', '#ffffff'], 'glacier'),
        ],
        hard: t('salamander', '阿里山山椒魚', '冰河時期留下來的孑遺生物，台灣有五種特有的山椒魚，躲在高山溪流源頭附近；台灣是山椒魚分布的最南邊', 'salamander', ['#7a5a36', '#c9a35a']), // 困難以上才挖得到
      },
      {
        name: '河口與紅樹林',
        enemies: [
          e('pleco', '琵琶鼠魚', '從南美洲引進的觀賞魚，被棄養後在河川、埤塘大量繁殖，會吃原生的小魚', 'fish', ['#5a4a3a', '#c9a87a'], 'pleco'),
          e('crayfish', '美國螯蝦', '外來種，吃掉水裡的原生小動物', 'crayfish', ['#c8402a', '#7a2416']),
          e('tilapia', '吳郭魚', '1946 年吳振輝和郭啟彰從新加坡帶回台灣，名字就是紀念他們；是養殖魚，但跑到野外就變成入侵種', 'fish', ['#7a8a8a', '#c9d6d0']),
        ],
        boss: e('wastewater', '工業廢水', '沒處理乾淨的廢水流進河裡', 'pipeout', ['#5a5a6a', '#8ad04a']),
        treasures: [
          t('hard-clam', '文蛤', '台灣西南沿海常見的養殖貝類', 'clam', ['#d8c8a8', '#8a7a5a']),
          t('propagule', '水筆仔的胎生苗', '紅樹林的種子在樹上就先發芽，掉下來插進泥裡長大', 'sprout', ['#6a9a3a', '#8a5a3a']),
          t('mudskipper', '彈塗魚', '會用胸鰭在泥灘上爬、跳的魚', 'mudskipper', ['#8a7a5a', '#4a8ad0']),
          t('fiddler', '台灣招潮蟹的大螯', '台灣西海岸唯一的特有種招潮蟹，公的一隻螯特別大，退潮時揮來揮去', 'claw', ['#e86a3a', '#f8d06a']),
        ],
        hard: t('otter', '歐亞水獺的足印', '以前台灣本島到處都有，現在只剩金門還有野生的，大約一、兩百隻，是極危物種', 'paw', ['#c9b48a', '#4a3a2a'], 'otter'), // 困難以上才挖得到
      },
      {
        name: '西海岸淺海',
        enemies: [
          e('gillnet', '刺網', '台灣白海豚最大的威脅之一，被纏住就浮不上來換氣', 'gillnet', ['#3a8ad0', '#9fd0e8']),
          e('sea-bag', '塑膠袋', '海龜可能把飄在水裡的塑膠袋當成水母或海藻吃下去', 'jellybag', ['#f2f6f8', '#c0ccd4']),
          e('noise', '水下噪音', '海上施工的聲音會干擾海豚靠聲音找食物、找同伴', 'noise', ['#6a6a8a', '#ffe680']),
        ],
        boss: e('ghost-net', '鬼網', '被丟在海裡的廢漁網，會一直纏住經過的動物', 'net', ['#4a5a6a', '#8a9aaa'], 'big'),
        treasures: [
          t('oyster', '牡蠣殼', '彰化芳苑的潮間帶泥太軟、船開不進去，從日治時期就用牛車下海採蚵，2016 年登錄為無形文化資產', 'oyster', ['#9a9a8a', '#e8e6dc']),
          t('sea-glass', '海玻璃', '碎玻璃被海浪磨很多年，變成圓圓霧霧的小石頭', 'seaglass', ['#7ad0b0', '#c8f0e0']),
          t('horseshoe', '鱟', '金門的「活化石」，四億年前就出現了，比恐龍還早；血液含銅所以是藍色的，可以用來檢驗細菌毒素', 'horseshoe', ['#7a6a3a', '#c9b06a']),
          t('dolphin-id', '白海豚的身分證', '研究人員靠每隻身上不同的斑點認出牠們；白海豚又叫「媽祖魚」，全台灣大約只剩 50 隻', 'card', ['#f4b6c6', '#4a8ad0']),
        ],
        hard: t('algal-reef', '藻礁的殼狀珊瑚藻', '桃園的藻礁是殼狀珊瑚藻一層層長出來的，最早從大約 7,600 年前開始；一級保育類的柴山多杯孔珊瑚也住在這裡', 'algal', ['#d890a8', '#f6e0e6']), // 困難以上才挖得到
      },
      {
        name: '珊瑚礁',
        enemies: [
          e('cots', '棘冠海星（大量爆發）', '原生種，但數量暴增時會把整片珊瑚吃光；2024 年東沙環礁大爆發，研究人員一個夏天就清除了一千八百多隻', 'starfish', ['#8a4ad0', '#e06a8a']),
          e('sunscreen', '傷珊瑚的防曬乳', '氧苯酮之類的防曬成分會傷害珊瑚，帛琉等地已經立法禁止', 'bottle', ['#f2d23a', '#ffffff']),
          e('straw', '吸管', '可能卡進海龜的鼻子', 'straw', ['#e84a6a', '#ffffff']),
        ],
        boss: e('bleaching', '白化熱浪', '海水太熱，珊瑚把共生藻趕走，整片變白', 'heat', ['#ff8a5a', '#f6f6f6'], 'sea'),
        treasures: [
          t('coral-sand', '珊瑚砂', '白色的沙灘很多是碎珊瑚和貝殼磨成的', 'sand', ['#f2e6c8', '#e0c89a']),
          t('hermit-shell', '寄居蟹換下的殼', '寄居蟹長大要換更大的殼；把貝殼撿回家，牠們就沒房子住', 'snailshell', ['#e8a86a', '#f8e0c0']),
          t('red-coral', '寶石紅珊瑚', '1980 年代台灣的寶石珊瑚一年捕撈超過 350 公噸，宜蘭南方澳到現在還保留珊瑚雕刻的傳統', 'coral', ['#e8403a', '#ff9a8a']),
          t('giant-clam', '硨磲貝', '珊瑚礁裡最大的貝類，澎湖、台東都禁止採捕，綠島還在做復育', 'clam', ['#6a9ad0', '#d8e8f0'], 'giant'),
        ],
        hard: t('big-mushroom', '綠島大香菇', '綠島海底一株高約 10 公尺的微孔珊瑚，推測有一千多歲，一年只長高約 1 公分；2016 年莫蘭蒂颱風把它打倒，倒下之後還繼續活著', 'mushroomcoral', ['#c9a35a', '#f2c641']), // 困難以上才挖得到
      },
      {
        name: '黑潮與深海',
        enemies: [
          e('microplastic', '微塑膠', '塑膠碎成看不見的小顆粒，在深海也找得到', 'particles', ['#ff7aa8', '#7ad0f0']),
          e('deep-bag', '深海塑膠袋', '世界最深的馬里亞納海溝，在 10,898 公尺深的地方也發現過塑膠袋', 'bag', ['#c0c8d0', '#5a6a7a'], 'deep'),
          e('trawl', '底拖網', '把海底刮過一遍，連珊瑚和不要的魚一起撈起來', 'trawl', ['#5a6a7a', '#c9a24a']),
        ],
        boss: e('garbage-patch', '海洋垃圾帶', '洋流把垃圾集中成一大片漂流的垃圾', 'garbage', ['#6a7a8a', '#e8503a']),
        treasures: [
          t('flying-fish', '飛魚', '蘭嶼達悟族每年大約三月用招魚祭揭開飛魚季，有很多傳統的規矩', 'flyingfish', ['#3a6ab0', '#c8e0f0']),
          t('mahi-scale', '鬼頭刀的鱗片', '追著飛魚游來，達悟族會用飛魚當餌釣牠', 'scale', ['#3ab06a', '#f2d23a']),
          t('nautilus', '鸚鵡螺的殼', '殼裡分成一格一格，靠調整空氣在海裡浮沉', 'nautilus', ['#f2e6d0', '#c0603a']),
          t('penghu-jaw', '澎湖原人的下顎骨', '漁民在澎湖海溝撈到的古人類化石；2025 年科學家分析骨頭裡的古老蛋白質，確認這是一位丹尼索瓦人男性', 'fossil', ['#d8c8a8', '#8a7a5a'], 'jaw'),
        ],
        hard: t('whale-shark', '鯨鯊的斑點', '世界上最大的魚，肉白嫩被漁民叫「豆腐鯊」；1995 年台灣一年捕了 272 尾，2008 年起全面禁捕', 'sharkspot', ['#4a6a82', '#f4f4f0']), // 困難以上才挖得到
      },
    ],
  }

  // 每一層的建議等級（第一輪）：第 1 層 1～7、第 2 層 8～14……（原本的地圖都是 5 層；層數不一樣的造型包地圖見 layerLevels）
  const LAYER_LEVELS = [[1, 7], [8, 14], [15, 21], [22, 28], [29, 35]]
  // 一輪的等級範圍（Lv.1～35）照這張地圖的層數平均分；5 層剛好是上面的表
  const CYCLE_SPAN = 35
  const GEAR_TIERS = 5 // 裝備、飾品的名字和圖示固定 5 個，照深度對過去

  /** 這張地圖有幾層（認不得的地圖當 5 層）。 */
  function layerCount(region) {
    return (MAPS[region] && MAPS[region].length) || 5
  }

  /** 第一輪這一層的等級範圍 [最低, 最高]：35 級照層數平均分。 */
  function layerLevels(region, layer) {
    const n = layerCount(region)
    return [Math.floor((CYCLE_SPAN * layer) / n) + 1, Math.floor((CYCLE_SPAN * (layer + 1)) / n)]
  }

  /** 這一層有多深：第 1 層是 0、最後一層是 4（跟 5 層的地圖第幾層一樣），用來算強化材料、探險。 */
  function layerDepth(region, layer) {
    const n = layerCount(region)
    return n > 1 ? (layer * (GEAR_TIERS - 1)) / (n - 1) : 0
  }

  /** 這一層掉的裝備用第幾個名字和圖示（0～4）：照深度四捨五入，5 層的地圖就是第幾層。 */
  function gearTier(region, layer) {
    return Math.max(0, Math.min(GEAR_TIERS - 1, Math.round(layerDepth(region, layer))))
  }

  // ---------------------------------------------------------------- 小工具

  /** 第幾輪的名字：普通 1、普通 2、普通 3、困難 1、困難 2…… */
  function cycleName(c) {
    return c < 3 ? `普通 ${c + 1}` : `困難 ${c - 2}`
  }

  /** 所有收藏品攤平，方便用 id 找：{ id: { ...treasure, region, layer, rarity, hard } }；hard 是困難以上才挖得到的（算傳說） */
  const TREASURES = {}
  const ENEMIES = {}
  for (const region of REGION_ORDER) indexMap(region)

  // 原本的內容（造型包加進來之前），設定視窗的「原本的地圖和角色」、桌面上的動物用
  const BUILTIN_REGIONS = REGION_ORDER.slice()
  const BUILTIN_MASCOTS = MASCOT_ORDER.slice()

  // ---------------------------------------------------------------- 造型包

  /**
   * 把一個造型包的內容加進上面的清單（主程序讀完造型包、冒險視窗拿到造型包的資料時各叫一次，見 docs/skins.md）。
   * pack 是主程序 skins.js 檢查、整理過的格式：id 都已經加上「造型包 id:」，不會跟原本的或別的造型包撞名。
   * 地圖照 base（sky / land / water）借天賦、飾品的詞條和地區共鳴；名字、圖都是造型包自己的。
   */
  function addPack(pack) {
    for (const m of pack.maps) {
      if (REGIONS[m.id]) continue
      const base = REGIONS[m.base]
      REGIONS[m.id] = {
        id: m.id,
        name: m.name,
        verb: '找到',
        intro: m.intro || '',
        mascots: pack.characters.filter((c) => c.map === m.id).map((c) => c.id),
        series: m.series,
        seriesStats: base.seriesStats,
        accNames: m.accNames,
        materials: {
          common: { id: `${m.id}:common`, name: m.materials.common.name, icon: m.materials.common.icon || null },
          rare: { id: `${m.id}:rare`, name: m.materials.rare.name, icon: m.materials.rare.icon || null },
        },
        resonance: base.resonance,
        talents: base.talents,
        title: `${m.name}收藏家`,
        base: m.base,
        colors: m.colors || null,
        background: m.background || null,
        accIcons: m.accIcons || null,
        pack: pack.id,
      }
      REGION_ORDER.push(m.id)
      MAPS[m.id] = m.layers.map((L) => ({
        name: L.name,
        enemies: L.enemies.map((e) => ({ id: e.id, name: e.name, fact: e.fact, art: { pack: pack.id, anims: e.anims, size: e.size } })),
        boss: { id: L.boss.id, name: L.boss.name, fact: L.boss.fact, art: { pack: pack.id, anims: L.boss.anims, size: L.boss.size } },
        treasures: L.treasures.map((t) => ({ id: t.id, name: t.name, fact: t.fact, rarity: t.rarity, art: { pack: pack.id, icon: t.icon } })),
        hard: L.hard ? { id: L.hard.id, name: L.hard.name, fact: L.hard.fact, art: { pack: pack.id, icon: L.hard.icon } } : null,
        background: L.background || null,
      }))
      indexMap(m.id)
    }
    for (const c of pack.characters) {
      if (MASCOTS[c.id] || !REGIONS[c.map]) continue
      MASCOTS[c.id] = {
        name: c.name,
        region: c.map,
        trait: c.trait || '',
        ap: c.ap,
        weapon: { names: c.weapon.names, sig: c.weapon.sig, icons: c.weapon.icons },
        armor: { names: c.armor.names, main: c.armor.main, sig: c.armor.sig, icons: c.armor.icons },
        pack: pack.id,
        size: c.size,
        move: c.move,
        anims: c.anims,
      }
      MASCOT_ORDER.push(c.id)
    }
  }

  /**
   * 這一層的背景圖：這層自己的，沒有就用地圖預設的；都沒有（原本的地圖都沒有）回傳 null，照顏色畫。
   * 回傳 { pack, file, crop, w, h }：file 是造型包資料夾裡的路徑，crop 是 [x, y, 寬, 高] 或 null（整張）。
   */
  function layerBackground(region, layer) {
    const reg = REGIONS[region]
    const L = MAPS[region] && MAPS[region][layer]
    const bg = (L && L.background) || (reg && reg.background)
    return bg && reg.pack ? { pack: reg.pack, ...bg } : null
  }

  /** 收藏品、敵人攤平的索引（原本的地圖在下面建，造型包的地圖在 addPack 裡建）。 */
  function indexMap(region) {
    MAPS[region].forEach((layer, li) => {
      // 稀有度：造型包的可以自己設（rarity），沒設的照順序（原本的地圖每層 4 個就是普通、稀有、史詩、傳說）
      layer.treasures.forEach((tr, i) => {
        if (!Number.isInteger(tr.rarity)) tr.rarity = Math.min(3, i)
        TREASURES[tr.id] = { ...tr, region, layer: li, rarity: tr.rarity }
      })
      if (layer.hard) TREASURES[layer.hard.id] = { ...layer.hard, region, layer: li, rarity: 3, hard: true }
      layer.enemies.forEach((en) => { ENEMIES[en.id] = { ...en, region, layer: li, boss: false } })
      ENEMIES[layer.boss.id] = { ...layer.boss, region, layer: li, boss: true }
    })
  }

  /**
   * 成就：達成就解鎖同名的稱號（角色可以自己選要戴哪個），另外送一些收藏點數。
   * stat 是引擎算的哪一個數字（見 engine.js 的 achievementStats），到 goal 就達成。
   */
  const ACHIEVEMENTS = [
    { id: 'kill100', group: 'battle', title: '見習巡守員', desc: '打倒 100 隻敵人', stat: 'kills', goal: 100, points: 20 },
    { id: 'kill1000', group: 'battle', title: '生態巡守員', desc: '打倒 1,000 隻敵人', stat: 'kills', goal: 1000, points: 60 },
    { id: 'kill10000', group: 'battle', title: '外來種剋星', desc: '打倒 10,000 隻敵人', stat: 'kills', goal: 10000, points: 150 },
    { id: 'boss1', group: 'battle', title: '初次討伐', desc: '打倒第一個頭目', stat: 'bossKills', goal: 1, points: 20 },
    { id: 'boss15', group: 'battle', title: '頭目獵人', desc: '打倒 15 個頭目', stat: 'bossKills', goal: 15, points: 60 },
    { id: 'cycle1', group: 'battle', title: '再戰一輪', desc: '打穿一張地圖的普通 1', stat: 'cycle', goal: 1, points: 60 },
    { id: 'cycle3', group: 'battle', title: '困難開拓者', desc: '打穿普通 3，進入困難輪次', stat: 'cycle', goal: 3, points: 150 },
    { id: 'exped10', group: 'exped', title: '探險新手', desc: '夥伴探險回來 10 趟', stat: 'expeds', goal: 10, points: 20 },
    { id: 'exped100', group: 'exped', title: '老練嚮導', desc: '夥伴探險回來 100 趟', stat: 'expeds', goal: 100, points: 60 },
    { id: 'exped500', group: 'exped', title: '傳奇探險隊', desc: '夥伴探險回來 500 趟', stat: 'expeds', goal: 500, points: 150 },
    { id: 'book30', group: 'exped', title: '收藏同好', desc: '圖鑑收集 30 種收藏品', stat: 'treasures', goal: 30, points: 60 },
    { id: 'sky', group: 'exped', title: '天空收藏家', desc: '集滿天空的 20 種收藏品', stat: 'bookSky', goal: 20, points: 100 },
    { id: 'land', group: 'exped', title: '大地收藏家', desc: '集滿大地的 20 種收藏品', stat: 'bookLand', goal: 20, points: 100 },
    { id: 'water', group: 'exped', title: '水域收藏家', desc: '集滿水域的 20 種收藏品', stat: 'bookWater', goal: 20, points: 100 },
    { id: 'hard15', group: 'exped', title: '秘境博物學家', desc: '集滿 15 種困難限定的收藏品', stat: 'hard', goal: 15, points: 200 },
    { id: 'lv60', group: 'grow', title: '滿級冒險家', desc: '有一隻吉祥物到 Lv.60', stat: 'level', goal: 60, points: 60 },
    { id: 'team20', group: 'grow', title: '全員出動', desc: '八隻吉祥物都到 Lv.20', stat: 'team20', goal: 8, points: 60 },
    { id: 'rebirth1', group: 'grow', title: '重新出發', desc: '第一次轉生', stat: 'rebirthTotal', goal: 1, points: 60 },
    { id: 'rebirth10', group: 'grow', title: '十轉傳說', desc: '同一隻吉祥物轉生 10 次', stat: 'rebirthMax', goal: 10, points: 200 },
    { id: 'legend1', group: 'gear', title: '金光閃閃', desc: '拿到第一件傳說裝備', stat: 'legendGear', goal: 1, points: 20 },
    { id: 'plus10', group: 'gear', title: '強化大師', desc: '把一件裝備強化到 +10', stat: 'maxPlus', goal: 10, points: 60 },
    { id: 'trade1000', group: 'gear', title: '精打細算', desc: '多的收藏品累積換到 1,000 點', stat: 'pointsEarned', goal: 1000, points: 60 },
    { id: 'hours24', group: 'time', title: '一日之友', desc: '冒險累積 24 小時', stat: 'hours', goal: 24, points: 20 },
    { id: 'hours200', group: 'time', title: '長期陪伴', desc: '冒險累積 200 小時', stat: 'hours', goal: 200, points: 60 },
    { id: 'hours1000', group: 'time', title: '千時之約', desc: '冒險累積 1,000 小時', stat: 'hours', goal: 1000, points: 150 },
  ]
  const ACH_GROUPS = [['battle', '⚔️ 戰鬥'], ['exped', '🧭 探險與圖鑑'], ['grow', '🌟 成長'], ['gear', '🎁 裝備與兌換'], ['time', '⏳ 陪伴']]

  return {
    ACHIEVEMENTS,
    ACH_GROUPS,
    RARITIES,
    STATS,
    REGIONS,
    REGION_ORDER,
    MASCOTS,
    MASCOT_ORDER,
    MAPS,
    LAYER_LEVELS,
    CYCLE_SPAN,
    layerCount,
    layerLevels,
    layerDepth,
    gearTier,
    layerBackground,
    TREASURES,
    ENEMIES,
    cycleName,
    addPack,
    BUILTIN_REGIONS,
    BUILTIN_MASCOTS,
    LEVEL_CAP: 60,
    MAX_REBIRTH: 10,
    BAG_SIZE: 100,
    PENDING_SIZE: 10,
    TALENT_MAX: 10,
  }
})
