// 清理舊版留在 %TEMP% 的程式副本（src/main/temp-cleanup.js）：只刪自己的舊副本，
// 不刪正在跑的這份、不刪別的程式、資料夾裡有程式正在執行時跳過。
// 在 .tmp/temp-cleanup-test 底下做一個假的 %TEMP%，不會碰到真的暫存資料夾。
// 用法：node scripts/temp-cleanup-test.js
'use strict'

const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { findOldCopies, removeOldCopies, TRASH_SUFFIX } = require('../src/main/temp-cleanup')

const ROOT = path.join(__dirname, '..')
const TEMP = path.join(ROOT, '.tmp', 'temp-cleanup-test')

let failed = 0
function assert(ok, label) {
  if (!ok) failed++
  console.log(`${ok ? 'OK' : '✗'} ${label}`)
}

/** asar 檔：第 12～15 個位元組是檔案清單（JSON）的長度，清單從第 16 個位元組開始。 */
function fakeAsar(files) {
  const tree = { files: {} }
  for (const f of files) {
    let node = tree
    for (const part of f.split('/').slice(0, -1)) node = node.files[part] = node.files[part] || { files: {} }
    node.files[f.split('/').pop()] = { size: 1, offset: '0' }
  }
  const json = Buffer.from(JSON.stringify(tree))
  const head = Buffer.alloc(16)
  head.writeUInt32LE(4, 0)
  head.writeUInt32LE(json.length + 8, 4)
  head.writeUInt32LE(json.length + 4, 8)
  head.writeUInt32LE(json.length, 12)
  return Buffer.concat([head, json, Buffer.from('x')])
}

const OUR_ASAR = ['package.json', 'src/main/main.js', 'src/main/tray-icon.js', 'src/renderer/crab.js']
const OTHER_ASAR = ['package.json', 'src/main.js', 'src/renderer/app.js']

/** 做一個看起來像解壓出來的程式資料夾。full: false 是被刪到只剩鎖住的檔案（exe、app.asar）。 */
function makeCopy(name, { exe = 'Pawformance.exe', ours = true, full = true } = {}) {
  const dir = path.join(TEMP, name)
  fs.mkdirSync(path.join(dir, 'resources', 'locales'), { recursive: true })
  fs.writeFileSync(path.join(dir, exe), 'exe')
  fs.writeFileSync(path.join(dir, 'resources', 'app.asar'), fakeAsar(ours ? OUR_ASAR : OTHER_ASAR))
  if (full) {
    fs.writeFileSync(path.join(dir, 'resources', 'probe.ps1'), 'probe')
    fs.writeFileSync(path.join(dir, 'resources', 'locales', 'zh-TW.pak'), 'pak')
  }
  return dir
}

async function main() {
  fs.rmSync(TEMP, { recursive: true, force: true })
  fs.mkdirSync(TEMP, { recursive: true })

  const current = makeCopy('Pawformance') // 之後固定用的名稱
  const currentOld = makeCopy('3NH5sOOuboEqPXiuRj4EJSbl7NC') // 假裝這是正在跑的
  const old1 = makeCopy('3L2evQMwUNZsChLau0M887r3IzT', { exe: 'Monitor-CPU.exe' })
  const old2 = makeCopy('3NAXNrHw5Wdqzndc9XAn23PmSgg')
  const half = path.join(TEMP, '3MoHsuc1GWCqfRoJAmYQplHYG0S' + TRASH_SUFFIX) // 上次刪到一半
  fs.mkdirSync(half)
  fs.writeFileSync(path.join(half, 'leftover.dll'), 'x')
  const damaged = makeCopy('3NAnxbVi6Hou8J2A04Noykmp9cv', { full: false }) // 開著時再點 exe，被刪到只剩鎖住的檔案
  const otherApp = makeCopy('3Mzmz5Z8sxu7ZUpnPCbmLSlFgmu', { ours: false }) // 別的 electron 程式剛好也叫 Pawformance.exe
  const noAsar = makeCopy('3MoVLTjeuiTTxuX5LYXWwmUSyJe')
  fs.writeFileSync(path.join(noAsar, 'resources', 'app.asar'), 'not an asar') // 格式不對的 app.asar
  const otherName = makeCopy('SomeOtherFolder') // 名稱不像
  const fileOnly = path.join(TEMP, '3N044ZYEOZwxcJlhAhd2NjC2tzm')
  fs.writeFileSync(fileOnly, 'not a dir')

  const found = findOldCopies(TEMP, currentOld).sort()
  assert(JSON.stringify(found) === JSON.stringify([old1, old2, damaged, half].sort()), '找到兩份舊副本、不完整的那份和刪到一半的那份')

  const removed = await removeOldCopies(TEMP, currentOld)
  assert(removed.length === 4, `刪掉 4 個（實際 ${removed.length} 個）`)
  assert(![old1, old2, damaged, half].some((d) => fs.existsSync(d)), '舊副本都不見了')
  assert(![old1, old2, damaged].some((d) => fs.existsSync(d + TRASH_SUFFIX)), '沒留下改過名的資料夾')
  assert(fs.existsSync(path.join(currentOld, 'resources', 'app.asar')), '正在跑的那份完整留著')
  assert(fs.existsSync(path.join(current, 'Pawformance.exe')), '固定名稱的資料夾不動')
  assert(fs.existsSync(path.join(otherApp, 'Pawformance.exe')), 'app.asar 裡沒有爪印的檔案（別的程式）不動')
  assert(fs.existsSync(path.join(noAsar, 'Pawformance.exe')), 'app.asar 格式不對的不動')
  assert(fs.existsSync(path.join(otherName, 'Pawformance.exe')), '名稱不像的資料夾不動')
  assert(fs.existsSync(fileOnly), '同名的檔案不動')

  // 資料夾裡的程式正在執行（例如舊版還開著）：Windows 不讓改名，整個跳過、一個檔案都不刪
  if (process.platform === 'win32') {
    const busy = makeCopy('3NDMX3JZCTS9rdHo71RX7TsNSM1')
    const busyExe = path.join(busy, 'Pawformance.exe')
    fs.copyFileSync(process.execPath, busyExe) // 拿 node.exe 假裝成舊版的程式
    const child = spawn(busyExe, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' })
    await new Promise((r) => setTimeout(r, 1000))
    try {
      const r = await removeOldCopies(TEMP, currentOld)
      assert(r.length === 0, '程式正在執行的資料夾不刪')
      assert(fs.existsSync(path.join(busy, 'resources', 'locales', 'zh-TW.pak')), '裡面的檔案一個都沒少')
    } finally {
      child.kill()
      await new Promise((r) => child.once('exit', r))
    }
    const r = await removeOldCopies(TEMP, currentOld)
    assert(r.length === 1 && !fs.existsSync(busy), '程式結束後就刪得掉')
  }

  assert(findOldCopies(path.join(TEMP, 'not-exist'), current).length === 0, '暫存資料夾讀不到時什麼都不做')

  fs.rmSync(TEMP, { recursive: true, force: true })
  console.log(failed ? `${failed} 項失敗` : '全部通過')
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
