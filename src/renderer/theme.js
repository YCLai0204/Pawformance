'use strict'

// 設定視窗的明亮／黑暗模式（settings.js 的 THEME_KEY）：'light'、'dark'，或 'system' 跟著 Windows 的設定。
// 在 <head> 載入，畫面出來前就套好，打開設定視窗時才不會先閃一下另一種顏色。
;(function () {
  let theme = 'system'
  try { theme = localStorage.getItem('settings-theme') || 'system' } catch (_) { /* 讀不到就跟著 Windows */ }
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
})()
