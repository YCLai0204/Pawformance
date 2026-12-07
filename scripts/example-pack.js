'use strict'

/**
 * 產生範例造型包：examples/skins/example/（pack.json、images/、說明.md）。背景圖也在 example-pack-page.js 畫。
 *
 * 圖是用 Pawformance 自己的畫法（黑熊、螃蟹、小鳥、櫻花鉤吻鮭，冒險模式的 Q 版怪物和圖示）在隱藏視窗裡
 * 一格一格畫出來、拼成 sprite sheet（畫法在 example-pack-page.js），跟 npm run icon 一樣的做法。
 * 這個造型包會打包進 exe（package.json 的 extraResources），造型包視窗可以「裝進來」或「匯出到資料夾」給使用者參考；
 * 改了畫法或格式之後重跑這支就會更新：
 *
 *   npm run example-pack
 */

const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')
const skins = require('../src/main/skins')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(ROOT, 'examples', 'skins', 'example')
const ART = ['crab.js', 'bird.js', 'bear.js', 'salmon.js', 'rpg-art.js'].map((f) => path.join(ROOT, 'src', 'renderer', f))

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: false } })
  let code = 0
  try {
    await win.loadURL('about:blank')
    for (const f of ART) await win.webContents.executeJavaScript(fs.readFileSync(f, 'utf8'))
    const res = await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, 'example-pack-page.js'), 'utf8'))
    // 整個資料夾重新產生（只動 examples/skins/example）
    fs.rmSync(OUT, { recursive: true, force: true })
    for (const [id, s] of Object.entries(res.sheets)) {
      const dir = path.join(OUT, 'images', s.folder)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `${id}.png`), Buffer.from(s.dataUrl.slice(s.dataUrl.indexOf(',') + 1), 'base64'))
    }
    const bgDir = path.join(OUT, 'images', 'backgrounds')
    fs.mkdirSync(bgDir, { recursive: true })
    for (const [file, url] of Object.entries(res.backgrounds)) fs.writeFileSync(path.join(bgDir, file), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    fs.writeFileSync(path.join(OUT, 'pack.json'), JSON.stringify(res.pack, null, 2) + '\n')
    fs.copyFileSync(path.join(__dirname, 'example-pack-readme.md'), path.join(OUT, '說明.md'))
    // 跟匯入時一樣的檢查
    const r = skins.validatePack(OUT)
    let bytes = 0
    for (const f of fs.readdirSync(path.join(OUT, 'images'), { recursive: true })) {
      const st = fs.statSync(path.join(OUT, 'images', f))
      if (st.isFile()) bytes += st.size
    }
    console.log(`範例造型包：${OUT}（圖片 ${Object.keys(res.sheets).length} 張、背景 ${Object.keys(res.backgrounds).length} 張，共 ${(bytes / 1024).toFixed(0)} KB）`)
    for (const [id, s] of Object.entries(res.pack.sheets)) console.log(`  ${id.padEnd(12)} ${s.file.padEnd(34)} 每格 ${s.frameW}×${s.frameH}${s.anchorY ? `，腳底往上 ${s.anchorY}` : ''}${s.faceLeft ? '，面向左' : ''}`)
    console.log(r.ok ? '檢查通過' : `檢查沒過：\n${r.errors.join('\n')}`)
    for (const w of r.warnings) console.log(`提醒：${w}`)
    if (!r.ok) code = 1
  } catch (err) {
    console.error('產生失敗：', err)
    code = 1
  }
  win.destroy()
  app.exit(code)
})
