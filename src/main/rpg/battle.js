'use strict'

/**
 * 一場戰鬥（企劃見 docs/rpg.md 的「怎麼算」）：
 *   1. 速度高的先動手；速度是對方兩倍以上時一回合打兩下
 *   2. 先看對方有沒有閃開（閃避率，上限 40%）
 *   3. 傷害 = 攻擊 × 攻擊 ÷（攻擊 + 對方防禦）× 0.9～1.1 的亂數；爆擊（上限 60%）再乘上爆擊傷害
 *   4. 最多 20 回合，打不完算平手
 * 回傳每一下的紀錄（冒險視窗照著播動畫）和結果。a 是吉祥物，b 是敵人；hp 是開打時的體力。
 */

const MAX_ROUNDS = 20
const EVA_CAP = 40
const CRIT_CAP = 60

function fight(a, b, random = Math.random) {
  const hp = { a: a.hp, b: b.hp }
  const turns = []
  const side = { a, b }
  const aFirst = a.spd > b.spd || (a.spd === b.spd && random() < 0.5)
  const first = aFirst ? 'a' : 'b'
  const second = aFirst ? 'b' : 'a'
  const fast = side[first].spd >= side[second].spd * 2 // 快的那一邊一回合打兩下
  const order = fast ? [first, first, second] : [first, second]

  let rounds = 0
  for (; rounds < MAX_ROUNDS && hp.a > 0 && hp.b > 0; rounds++) {
    for (const who of order) {
      const target = who === 'a' ? 'b' : 'a'
      if (hp.a <= 0 || hp.b <= 0) break
      const atk = side[who]
      const def = side[target]
      const turn = { who, miss: false, crit: false, dmg: 0 }
      if (random() * 100 < Math.min(EVA_CAP, def.eva)) {
        turn.miss = true
      } else {
        let dmg = (atk.atk * atk.atk) / (atk.atk + def.def) * (0.9 + 0.2 * random())
        if (random() * 100 < Math.min(CRIT_CAP, atk.crit)) {
          turn.crit = true
          dmg *= atk.critDmg / 100
        }
        turn.dmg = Math.max(1, Math.round(dmg))
        hp[target] = Math.max(0, hp[target] - turn.dmg)
      }
      turn.hpA = Math.round(hp.a)
      turn.hpB = Math.round(hp.b)
      turns.push(turn)
    }
  }
  const result = hp.b <= 0 ? 'win' : hp.a <= 0 ? 'lose' : 'draw'
  return { result, turns, hpA: hp.a, hpB: hp.b, rounds }
}

module.exports = { fight, EVA_CAP, CRIT_CAP }
