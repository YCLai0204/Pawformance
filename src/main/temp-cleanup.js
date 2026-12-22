'use strict'

/**
 * 清掉舊版 portable exe 留在 %TEMP% 的整份程式。
 *
 * portable exe 每次開啟都會把整個程式（約 270 MB）解壓到 %TEMP% 再執行，結束時才刪掉。
 * 1.7.0 以前的資料夾名稱是每次打包換一個（27 個英數字，例如 3NH5sOOuboEqPXiuRj4EJSbl7NC），
 * 而直接關機、程式被強制結束時不會刪，所以每用過一個版本就可能多留一份。
 * 之後打包固定用 %TEMP%\Pawformance（package.json 的 build.portable.unpackDirName），不會再越積越多；
 * 這裡負責把以前留下來的清掉。
 *
 * 只刪同時符合這些條件的資料夾，不會誤刪別的程式：
 *   - 直接在 %TEMP% 底下、名稱是 27 個英數字
 *   - 裡面有 Pawformance.exe 或 Monitor-CPU.exe（改名前的名稱）和 resources\app.asar，
 *     而且 app.asar 的檔案清單裡有 crab.js 和 tray-icon.js（第一版就有的檔案）
 * 不看 resources\probe.ps1：程式開著時再點一次 exe，啟動器會把沒鎖住的檔案都刪掉（probe.ps1 也是），
 * 留下來的不完整副本一樣要認得出來。
 *   - 不是現在正在跑的這一份
 * 舊版還開著的話不能刪，不然會刪到一半讓它壞掉。注意 Windows 允許把正在執行的程式所在的資料夾改名，
 * 所以不能用「改名失敗」來判斷；改用「用寫入模式打開 exe」：正在執行的 exe 一定打不開，打不開就跳過。
 * 確定沒在用之後先改名再刪，刪到一半失敗的話，下次啟動看到改過名的資料夾會再刪。
 */

// Electron 的 fs 會把 .asar 當成資料夾，檢查 app.asar 時就把它打開而且一直開著，
// 之後整個資料夾改不了名、也刪不掉（EPERM）。original-fs 把 .asar 當一般檔案；一般 node（測試）裡沒有它，用 fs
const fs = (() => {
  try {
    return require('original-fs')
  } catch (_) {
    return require('fs')
  }
})()
const os = require('os')
const path = require('path')

const OLD_DIR = /^[0-9A-Za-z]{27}$/
const TRASH_SUFFIX = '.pawformance-old'
const EXE_NAMES = ['Pawformance.exe', 'Monitor-CPU.exe']
// app.asar 的檔案清單裡要有這些檔案才算是爪印（第一版就有、到現在都還在）
const OUR_FILES = ['crab.js', 'tray-icon.js']
const ASAR_INDEX_MAX = 4 * 1024 * 1024
// 啟動後等一下再清，不跟啟動搶硬碟
const CLEANUP_DELAY_MS = 30000

function realPath(p) {
  try {
    return fs.realpathSync.native(p)
  } catch (_) {
    return p
  }
}

/**
 * 讀 asar 的檔案清單（JSON）。格式：第 12～15 個位元組是清單長度，清單從第 16 個位元組開始。
 * 讀不到或格式不對就回傳空字串。
 */
function asarIndex(file) {
  let fd = null
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(16)
    if (fs.readSync(fd, head, 0, 16, 0) < 16) return ''
    const size = head.readUInt32LE(12)
    if (size <= 0 || size > ASAR_INDEX_MAX) return ''
    const index = Buffer.alloc(size)
    return fs.readSync(fd, index, 0, size, 16) === size ? index.toString('utf8') : ''
  } catch (_) {
    return ''
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}

function isOldCopy(dir) {
  if (!EXE_NAMES.some((name) => fs.existsSync(path.join(dir, name)))) return false
  const index = asarIndex(path.join(dir, 'resources', 'app.asar'))
  return OUR_FILES.every((name) => index.includes(`"${name}":`))
}

/** 找出可以刪的舊副本；回傳完整路徑。tempDir、currentDir 可以給測試用。 */
function findOldCopies(tempDir = os.tmpdir(), currentDir = path.dirname(process.execPath)) {
  const temp = realPath(tempDir)
  const current = realPath(currentDir).toLowerCase()
  let names = []
  try {
    names = fs.readdirSync(temp)
  } catch (_) {
    return []
  }
  const found = []
  for (const name of names) {
    const full = path.join(temp, name)
    if (full.toLowerCase() === current) continue
    const trashed = name.endsWith(TRASH_SUFFIX) && OLD_DIR.test(name.slice(0, -TRASH_SUFFIX.length))
    if (!trashed && !OLD_DIR.test(name)) continue
    try {
      if (!fs.statSync(full).isDirectory()) continue
    } catch (_) {
      continue
    }
    // 已經改過名的是上次刪到一半的，裡面的檔案可能不齊全，不再檢查內容
    if (trashed || isOldCopy(full)) found.push(full)
  }
  return found
}

/** 資料夾裡的 exe 有沒有正在執行：正在執行的 exe 不能用寫入模式打開。 */
async function exeInUse(dir) {
  for (const name of EXE_NAMES) {
    const exe = path.join(dir, name)
    if (!fs.existsSync(exe)) continue
    try {
      const fh = await fs.promises.open(exe, 'r+')
      await fh.close()
    } catch (_) {
      return true
    }
  }
  return false
}

/** 刪掉找到的舊副本，回傳實際刪掉的資料夾。 */
async function removeOldCopies(tempDir, currentDir) {
  const removed = []
  for (const dir of findOldCopies(tempDir, currentDir)) {
    if (await exeInUse(dir)) continue // 舊版還開著
    let target = dir
    if (!dir.endsWith(TRASH_SUFFIX)) {
      target = dir + TRASH_SUFFIX
      try {
        await fs.promises.rename(dir, target)
      } catch (_) {
        continue // 正在使用中，或沒有權限：不動它
      }
    }
    try {
      await fs.promises.rm(target, { recursive: true, force: true, maxRetries: 2 })
      removed.push(dir)
    } catch (_) {
      // 下次啟動再試
    }
  }
  return removed
}

/** 只有打包好的 Windows 版才清（開發時 execPath 是 node_modules 裡的 electron.exe，不在 %TEMP%）。 */
function scheduleTempCleanup(isPackaged) {
  if (process.platform !== 'win32' || !isPackaged) return
  const timer = setTimeout(() => {
    removeOldCopies().catch(() => {})
  }, CLEANUP_DELAY_MS)
  if (timer.unref) timer.unref()
}

module.exports = { findOldCopies, removeOldCopies, scheduleTempCleanup, TRASH_SUFFIX }
