'use strict'

/**
 * 數值的顯示方式（使用率、溫度、網速、記憶體大小、電池），吉祥物的數值標籤、設定視窗最上面、右下角小圖示的提示共用。
 * 主程序（require）和視窗（<script>，掛在 window.Format）用同一份，三個地方的寫法才不會不一樣。
 * 放在 renderer 資料夾的原因跟 rpg-data.js 一樣：視窗用同一層的路徑載入。
 */
;(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.Format = api
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const NET_UNITS = ['bps', 'Kbps', 'Mbps', 'Gbps']
  const GB = 1024 ** 3

  const none = (v) => v === null || v === undefined || Number.isNaN(v)

  /** 有沒有讀到數字。 */
  function has(v) {
    return !none(v)
  }

  /** 使用率：「12%」；不到 1% 留一位小數（「0.4%」，不然會變成看起來像壞掉的「0%」）；抓不到是「N/A」。 */
  function percent(v) {
    if (none(v)) return 'N/A'
    const tenth = Math.round(v * 10) / 10
    return tenth > 0 && tenth < 1 ? `${tenth.toFixed(1)}%` : `${Math.round(v)}%`
  }

  /** 溫度：「58°C」（標籤上位子小，unit 給「°」）；讀不到是 null，呼叫的地方決定省略還是寫 N/A。 */
  function temp(v, unit = '°C') {
    return none(v) ? null : `${Math.round(v)}${unit}`
  }

  /**
   * 每秒幾個位元組 → 「3.2 Mbps」；抓不到是「N/A」。
   * 用位元（×8）、1000 進位，跟電信方案、工作管理員的單位一樣。
   */
  function netSpeed(bytes) {
    if (none(bytes)) return 'N/A'
    let v = Math.max(0, bytes) * 8
    let i = 0
    while (v >= 1000 && i < NET_UNITS.length - 1) {
      v /= 1000
      i++
    }
    // 小於 10 才留一位小數，大的數字小數點只會一直跳
    let text = i === 0 || v >= 10 ? String(Math.round(v)) : v.toFixed(1)
    if (text === '1000' && i < NET_UNITS.length - 1) {
      // 999.6 四捨五入會變成 1000，直接進到下一個單位
      text = '1.0'
      i++
    }
    return `${text} ${NET_UNITS[i]}`
  }

  /** 下載、上傳一起：「↓ 1.2 Mbps　↑ 90 Kbps」；兩個都抓不到就只有「N/A」。 */
  function net(n) {
    const v = n || {}
    if (none(v.down) && none(v.up)) return 'N/A'
    return `↓ ${netSpeed(v.down)}　↑ ${netSpeed(v.up)}`
  }

  /** 用了多少 / 總共多少：「7.2 / 15.7 GB」（跟工作管理員一樣 1024 進位）；抓不到是「N/A」。 */
  function usedOfTotal(used, total) {
    if (none(used) || none(total) || !(total > 0)) return 'N/A'
    return `${(used / GB).toFixed(1)} / ${(total / GB).toFixed(1)} GB`
  }

  /** 用了幾 %（四捨五入到整數）；抓不到是 null。 */
  function percentOf(used, total) {
    if (none(used) || none(total) || !(total > 0)) return null
    return Math.round((used / total) * 100)
  }

  /** 電池：「85%」，接著電源的話後面再加一段（預設「（接著電源）」）；沒有電池是 null。 */
  function battery(b, plugged = '（接著電源）') {
    if (!b || none(b.level)) return null
    return `${Math.round(b.level)}%${b.plugged ? plugged : ''}`
  }

  return { has, percent, temp, netSpeed, net, usedOfTotal, percentOf, battery }
})
