'use strict'

/**
 * 網速的顯示方式，吉祥物的數值標籤、設定視窗最上面、右下角小圖示的提示共用。
 * 主程序（require）和視窗（<script>，掛在 window.NetSpeed）用同一份。
 * 探測程式給的是每秒幾個位元組；顯示成位元（×8）、1000 進位的 Kbps / Mbps，跟電信方案、工作管理員的單位一樣。
 */
;(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.NetSpeed = api
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const UNITS = ['bps', 'Kbps', 'Mbps', 'Gbps']

  const none = (v) => v === null || v === undefined || Number.isNaN(v)

  /** 每秒幾個位元組 → 「3.2 Mbps」；抓不到是「N/A」。 */
  function formatNetSpeed(bytes) {
    if (none(bytes)) return 'N/A'
    let v = Math.max(0, bytes) * 8
    let i = 0
    while (v >= 1000 && i < UNITS.length - 1) {
      v /= 1000
      i++
    }
    // 小於 10 才留一位小數，大的數字小數點只會一直跳
    let text = i === 0 || v >= 10 ? String(Math.round(v)) : v.toFixed(1)
    if (text === '1000' && i < UNITS.length - 1) {
      // 999.6 四捨五入會變成 1000，直接進到下一個單位
      text = '1.0'
      i++
    }
    return `${text} ${UNITS[i]}`
  }

  /** 下載、上傳一起：「↓ 1.2 Mbps　↑ 90 Kbps」；兩個都抓不到就只有「N/A」。 */
  function formatNet(net) {
    const n = net || {}
    if (none(n.down) && none(n.up)) return 'N/A'
    return `↓ ${formatNetSpeed(n.down)}　↑ ${formatNetSpeed(n.up)}`
  }

  return { formatNetSpeed, formatNet }
})
