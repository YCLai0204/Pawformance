'use strict'

/**
 * 開發時的檢查工具（打包後不理）：
 *   - 再跑一次 `electron . --dev-shot=分頁` 會打開冒險視窗、切到那一頁，把那個視窗（只有那個視窗）截圖存到專案的 .tmp/；
 *     `--dev-test=rpg-hour` 之類的跟設定視窗的測試按鈕一樣。不用動到滑鼠鍵盤就能看畫面。
 *   - 設定視窗「測試」分頁的按鈕（testEgg）：彩蛋、小動作、冒險、動物互動。
 *
 * 從 main.js 拆出來（2026-12-10）；hooks：
 *   config()、update(patch)、applySettings(patch)   設定
 *   scheduleSalmonHatch()                          魚卵的孵化計時重新算
 *   toggleGuests()                                 呼叫所有生物（再一次收回）
 *   sendToMascots(channel, data)                   送給吉祥物和叫出來的客人
 *   mascotWindow()                                 吉祥物視窗
 *   openSettings({ inactive }) → 視窗、settingsWindow()  設定視窗（打開、現在開著的）
 *   adventure()、skinEditor()                      冒險模式、造型包視窗（還沒建立是 null）
 *   importSkin(path)                               匯入造型包
 */

const { app } = require('electron')
const fs = require('fs')
const path = require('path')

// 冒險模式的資料（--dev-rpg-active 檢查是不是認得的角色）
const D = require('../renderer/rpg-data')

// 設定視窗的測試按鈕可以送的彩蛋（rpg- 開頭的另外交給冒險模式）
const TEST_EGGS = ['dizzy', 'shake', 'rest', 'faint', 'holiday', 'feast', 'hatch', 'scoop', 'friends', 'typing', 'sleep', 'play', 'all']
// 換角色觸發的劇情：先換成前一隻，過一下再換成後一隻
const SCENES = { feast: ['salmon', 'bear'], scoop: ['spoonbill', 'crab'], friends: ['turtle', 'dolphin'] }

function createDevTools(hooks) {
  /** 設定視窗「測試」分頁的按鈕。 */
  function testEgg(name) {
    if (app.isPackaged) return
    // 冒險模式的測試：快轉、讓頭目出現、冒提示（見 adventure.js 的 test）
    if (typeof name === 'string' && name.startsWith('rpg-')) {
      const adventure = hooks.adventure()
      if (adventure) adventure.test(name)
      return
    }
    if (!TEST_EGGS.includes(name)) return
    const config = hooks.config()
    if (name === 'all') {
      if (config.showCrab) hooks.toggleGuests() // 桌面上的吉祥物關掉時不叫
      return
    }
    if (SCENES[name]) {
      if (name === 'feast' && config.salmonEgg) {
        // 黑熊吃鮭魚：還有魚卵的話先讓它孵化，才能換成鮭魚
        hooks.update({ salmonEgg: null })
        hooks.scheduleSalmonHatch()
      }
      const [from, to] = SCENES[name]
      hooks.applySettings({ mascot: from })
      setTimeout(() => hooks.applySettings({ mascot: to }), 2500)
      return
    }
    if (name === 'hatch') {
      // 魚卵 2 秒後孵化
      if (config.salmonEgg) {
        hooks.update({ salmonEgg: { ...config.salmonEgg, hatchAt: Date.now() + 2000 } })
        hooks.scheduleSalmonHatch()
      }
      return
    }
    hooks.sendToMascots('egg', name) // 叫出所有生物的時候大家一起做
  }

  /** 再跑一次程式時帶的 --dev-* 參數；認得的話回傳 true（就不當成「再打開一次 exe」）。 */
  function command(argv) {
    const arg = (name) => {
      const a = argv.find((x) => x.startsWith(`--${name}=`))
      return a ? a.slice(name.length + 3) : null
    }
    const adventure = hooks.adventure()
    const skinEditor = hooks.skinEditor()
    const imp = arg('dev-import-skin')
    if (imp) {
      const p = path.resolve(app.getAppPath(), imp)
      if (p.startsWith(path.join(app.getAppPath(), '.tmp'))) hooks.importSkin(p).then((r) => console.log('[dev-import-skin]', JSON.stringify({ ok: r.ok, id: r.id, errors: r.errors })))
      return true
    }
    const edit = arg('dev-editor-open')
    if (edit && skinEditor) {
      // 在編輯器打開 skins 裡的某個造型包（id）
      skinEditor.open({ inactive: true })
      console.log('[dev-editor-open]', JSON.stringify({ ok: skinEditor.devOpen(edit).ok }))
      return true
    }
    const active = arg('dev-rpg-active')
    if (active && adventure) {
      // 只換冒險裡的主角（桌面上的吉祥物不變），測造型包角色的戰鬥用；改任何設定就換回桌面上那隻
      if (D.MASCOTS[active]) adventure.setMascot(active)
      return true
    }
    const test = arg('dev-test')
    if (test && adventure) {
      if (test.startsWith('rpg-')) adventure.test(test)
      else if (test === 'all') { if (hooks.config().showCrab) hooks.toggleGuests() } // 呼叫所有生物（再一次就叫回去）
      else {
        const win = hooks.mascotWindow()
        if (win && !win.isDestroyed()) win.webContents.send('egg', test)
      }
      return true
    }
    const shot = arg('dev-shot')
    if (!shot) return false
    // 截圖前在頁面上跑的程式：--dev-js=…，或程式太長、塞不進命令列的時候 --dev-jsfile=.tmp/x.js（只讀專案裡的 .tmp）
    const devJs = () => {
      const file = arg('dev-jsfile')
      if (file) {
        const p = path.resolve(app.getAppPath(), file)
        if (p.startsWith(path.join(app.getAppPath(), '.tmp'))) return fs.readFileSync(p, 'utf8')
      }
      return arg('dev-js')
    }
    const name = shot.replace(/[^a-z0-9-]/gi, '')
    const out = (i) => path.join(app.getAppPath(), '.tmp', `shot-${name}${i ? `-${i + 1}` : ''}.png`)
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    // 冒險視窗的內容比視窗長：一段一段往下捲，存成 shot-分頁.png、shot-分頁-2.png……
    const capture = (w, js, close) => setTimeout(async () => {
      try {
        if (js) await w.webContents.executeJavaScript(js)
        await wait(900)
        const pages = close ? await w.webContents.executeJavaScript(
          `(() => { const s = document.getElementById('scroll'); return s ? Math.min(6, Math.ceil(s.scrollHeight / s.clientHeight)) : 1 })()`) : 1
        for (let i = 0; i < pages; i++) {
          if (i) {
            await w.webContents.executeJavaScript(`document.getElementById('scroll').scrollTop = ${i} * (document.getElementById('scroll').clientHeight - 40)`)
            await wait(400)
          }
          const image = await w.webContents.capturePage()
          fs.writeFileSync(out(i), image.toPNG())
          console.log(`[dev-shot] ${out(i)}`)
        }
      } catch (err) {
        console.error('[dev-shot] 失敗：', err)
      }
      if (close && !w.isDestroyed()) w.close()
    }, 1500)
    if (shot.startsWith('mascot')) {
      // 桌面上的吉祥物：--dev-shot=mascot-名字，可以配 --dev-js 先擺好姿勢（例如放到牆上）
      const win = hooks.mascotWindow()
      if (win && !win.isDestroyed()) capture(win, devJs())
    } else if (shot.startsWith('editor')) {
      // 造型包編輯器：--dev-shot=editor-名字，配 --dev-js 先切到哪一頁；開著不關
      if (skinEditor) capture(skinEditor.open({ inactive: true }), devJs(), false)
    } else if (shot.startsWith('settings')) {
      // 設定視窗：--dev-shot=settings-skins 打開設定視窗（不搶焦點）、切到那一頁，截完就關掉（本來就開著的不關）
      const tab = shot.split('-')[1] || 'mascot'
      const wasOpen = !!hooks.settingsWindow()
      const w = hooks.openSettings({ inactive: true })
      capture(w, `showTab(${JSON.stringify(tab)});${devJs() || ''}`, !wasOpen)
    } else if (adventure) {
      // 冒險視窗的分頁；打開但不搶焦點，截完就關掉。js 是截圖前在頁面上跑的（例如打開某件裝備的小視窗）
      // shot=current：使用者已經開著的冒險視窗，照原樣截目前看到的那一段，不換頁也不關
      if (shot === 'current') {
        if (adventure.isOpen()) capture(adventure.openWindow({ inactive: true }), null, false)
        return true
      }
      const js = devJs()
      const w = adventure.openWindow({ inactive: true })
      capture(w, `showTab(${JSON.stringify(shot.split('-')[0])});${js || ''}`, true)
    }
    return true
  }

  return { command, testEgg }
}

module.exports = { createDevTools }
