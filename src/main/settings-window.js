'use strict'

/**
 * 設定視窗在主程序這邊：打開（只會有一個）、標題列跟著明亮／黑暗換色、溫度讀不到的說明。
 * 設定視窗的 IPC（settings:*）還是在 main.js，那邊用 isSender 確認是不是設定視窗送來的。
 *
 * 從 main.js 拆出來（2026-12-10）；hooks：
 *   label    程式名稱（視窗標題、對話框標題）
 *   icon()   視窗圖示（兩個小腳掌；還沒畫好的話是吉祥物）
 */

const { BrowserWindow, screen, dialog, shell, nativeTheme } = require('electron')
const path = require('path')

// 設定視窗的標題列（titleBarOverlay）：Windows 的標題列藏起來，最上面那條是設定視窗自己畫的，
// 右上角的縮小、關閉按鈕還是 Windows 的，只是換成跟內容一樣的顏色（settings.css 的 --bg、--text、--muted）。
// 明亮／黑暗由設定視窗告訴我們（settings:titlebar）；視窗沒在使用時按鈕的符號變淡，跟一般視窗一樣。
// 冒險視窗、造型包視窗也用同一組顏色和高度
const TITLEBAR_HEIGHT = 34
const TITLEBAR_COLORS = {
  light: { color: '#fff6ea', symbolColor: '#4a3a30', inactive: '#b7a495' },
  dark: { color: '#1f1d2e', symbolColor: '#f3eefc', inactive: '#7d7699' },
}

function createSettingsWindow(hooks) {
  let win = null
  let theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'

  const alive = () => !!win && !win.isDestroyed()

  function applyTitleBar() {
    if (!alive()) return
    const c = TITLEBAR_COLORS[theme]
    try {
      win.setTitleBarOverlay({
        color: c.color,
        symbolColor: win.isFocused() ? c.symbolColor : c.inactive,
        height: TITLEBAR_HEIGHT,
      })
      win.setBackgroundColor(c.color)
    } catch (_) { /* 舊版 Windows 不支援就維持原樣 */ }
  }

  /** inactive：打開但不搶焦點（開發時截圖用，見 dev-tools.js）。回傳設定視窗。 */
  function open({ inactive = false } = {}) {
    if (alive()) {
      if (win.isMinimized()) win.restore()
      if (inactive) win.showInactive()
      else {
        win.show()
        win.focus()
      }
      return win
    }
    const work = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    win = new BrowserWindow({
      width: 460,
      height: Math.min(820 + TITLEBAR_HEIGHT, work.height - 40), // 內容約 820px，加上自己畫的標題列
      useContentSize: true,
      resizable: true,
      minWidth: 380,
      minHeight: 420,
      maximizable: false,
      fullscreenable: false,
      title: `${hooks.label} 設定`,
      icon: hooks.icon(), // 兩個小腳掌；還沒畫好的話先用吉祥物
      autoHideMenuBar: true,
      // 畫面出來前的底色，跟設定視窗的明亮／黑暗一致才不會閃一下（settings.css 的 --bg）
      backgroundColor: TITLEBAR_COLORS[theme].color,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: TITLEBAR_COLORS[theme].color,
        symbolColor: TITLEBAR_COLORS[theme].symbolColor,
        height: TITLEBAR_HEIGHT,
      },
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'settings-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    const w = win
    w.setMenu(null)
    w.webContents.on('console-message', (_e, level, message, line, source) => {
      if (level >= 2) console.error(`[settings] ${source}:${line} ${message}`)
    })
    w.loadFile(path.join(__dirname, '..', 'renderer', 'settings.html'))
    // ready-to-show 有時候很晚才來、甚至不來（視窗就一直藏著），所以頁面載入完也顯示一次當保險
    const reveal = () => {
      if (!w.isDestroyed() && !w.isVisible()) {
        if (inactive) w.showInactive()
        else w.show()
      }
    }
    w.once('ready-to-show', reveal)
    w.webContents.once('did-finish-load', () => setTimeout(reveal, 300))
    w.on('closed', () => { if (win === w) win = null })
    w.on('focus', applyTitleBar)
    w.on('blur', applyTitleBar)
    return w
  }

  function send(channel, data) {
    if (alive()) win.webContents.send(channel, data)
  }

  // 打包後 README 在 asar 裡、而且別台電腦不一定有能開 .md 的程式，所以直接用對話框說明。
  async function showTemperatureHelp() {
    const options = {
      type: 'info',
      title: hooks.label,
      message: '為什麼溫度顯示 N/A？',
      detail:
        'Windows 本身沒有提供通用的 CPU / GPU 溫度介面。筆電通常讀得到，' +
        '桌上型電腦多半需要核心驅動才能讀主機板上的感測器。\n\n' +
        '想看到溫度的話：\n' +
        '1. 下載並執行 LibreHardwareMonitor（免費開源）\n' +
        '2. 在 Options 勾選「WMI Provider」\n' +
        '3. 讓它留在背景執行\n\n' +
        '會自動偵測到，約 2 秒後就會出現溫度，不需要重開。\n' +
        '使用率不受影響，沒裝也一樣正常運作。',
      buttons: ['開啟 LibreHardwareMonitor 下載頁', '關閉'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }
    const { response } = alive() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    if (response === 0) shell.openExternal('https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases')
  }

  return {
    open,
    send,
    showTemperatureHelp,
    /** 開著的設定視窗（沒開是 null）。 */
    window: () => (alive() ? win : null),
    /** IPC 是不是設定視窗送來的：只有它能改設定、結束、重新啟動。 */
    isSender: (e) => alive() && e.sender === win.webContents,
    /** 兩個小腳掌的圖示畫好了：已經開著的設定視窗換上去。 */
    setIcon: (icon) => { if (alive()) win.setIcon(icon) },
    /** 設定視窗現在是明亮還是黑暗（其他視窗的標題列跟著用）。 */
    theme: () => theme,
    /** 設定視窗切換明亮／黑暗（或跟著 Windows 變了）：標題列跟著換色。 */
    setTheme: (t) => {
      theme = t === 'light' ? 'light' : 'dark'
      applyTitleBar()
    },
  }
}

module.exports = { createSettingsWindow, TITLEBAR_HEIGHT, TITLEBAR_COLORS }
