// 探測程式（src/main/probe.ps1）的測試：真的跑起來，收前幾行輸出，檢查每一行都是格式對的 JSON。
// 不檢查數值（每台電腦不一樣，GitHub 的測試機器沒有顯示卡、讀不到溫度），只檢查欄位都在、型別對、沒有 PowerShell 錯誤。
// 只有 Windows 才跑；用法：node scripts/probe-test.js
'use strict'

const path = require('path')
const assert = require('assert')
const { spawn } = require('child_process')

if (process.platform !== 'win32') {
  console.log('不是 Windows，跳過')
  process.exit(0)
}

const SCRIPT = path.join(__dirname, '..', 'src', 'main', 'probe.ps1')
const WANT_LINES = 3 // 第二行開始才有最吃 CPU 的程式、顯示卡記憶體
const TIMEOUT_MS = 90 * 1000 // 計數器第一次載入可能要好幾秒，測試機器又比較慢

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v) => v === null || isNum(v)
const strOrNull = (v) => v === null || typeof v === 'string'

function checkLine(d, n) {
  const where = `第 ${n} 行`
  for (const k of ['cpuTemp', 'gpuLoad', 'gpuTemp', 'netDown', 'netUp', 'batteryLevel']) {
    assert.ok(k in d, `${where} 少了 ${k}`)
    assert.ok(numOrNull(d[k]), `${where} 的 ${k} 要是數字或 null：${JSON.stringify(d[k])}`)
  }
  for (const k of ['cpuName', 'gpuName']) {
    assert.ok(k in d && strOrNull(d[k]), `${where} 的 ${k} 要是文字或 null`)
  }
  assert.ok(['none', 'nvidia-smi', 'hwmonitor', 'perfcounter'].includes(d.source), `${where} 的 source 不認得：${d.source}`)
  assert.ok(d.batteryPlugged === null || typeof d.batteryPlugged === 'boolean', `${where} 的 batteryPlugged 要是 true、false 或 null`)
  assert.ok(Array.isArray(d.vram), `${where} 的 vram 要是陣列（只有一張顯示卡也是）`)
  for (const v of d.vram) {
    assert.ok(typeof v.name === 'string' && isNum(v.used) && isNum(v.total) && v.total > 0, `${where} 的 vram 格式不對：${JSON.stringify(v)}`)
  }
  assert.ok(d.topCpu === null || Array.isArray(d.topCpu), `${where} 的 topCpu 要是陣列或 null`)
  for (const p of d.topCpu || []) {
    assert.ok(typeof p.name === 'string' && isNum(p.cpu), `${where} 的 topCpu 格式不對：${JSON.stringify(p)}`)
  }
}

const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-IntervalMs', '1000'], { windowsHide: true })
let out = ''
let err = ''
const lines = []
let done = false

function finish(code, msg) {
  if (done) return
  done = true
  clearTimeout(timer)
  child.kill()
  if (msg) console.error(msg)
  if (err.trim()) console.error(`PowerShell 的錯誤訊息：\n${err.trim()}`)
  process.exit(code)
}

const timer = setTimeout(() => finish(1, `${TIMEOUT_MS / 1000} 秒內只收到 ${lines.length} 行（要 ${WANT_LINES} 行）`), TIMEOUT_MS)

child.stdout.setEncoding('utf8')
child.stderr.setEncoding('utf8')
child.stderr.on('data', (s) => { err += s })
child.stdout.on('data', (s) => {
  out += s
  let i
  while ((i = out.indexOf('\n')) >= 0) {
    const line = out.slice(0, i).trim()
    out = out.slice(i + 1)
    if (!line) continue
    try {
      const d = JSON.parse(line)
      lines.push(d)
      checkLine(d, lines.length)
    } catch (e) {
      finish(1, `第 ${lines.length + 1} 行不對：${e.message}\n${line}`)
      return
    }
    if (lines.length >= WANT_LINES) {
      if (err.trim()) {
        finish(1, '輸出格式對，但 PowerShell 有錯誤訊息')
        return
      }
      const last = lines[lines.length - 1]
      console.log(`收到 ${lines.length} 行，格式 OK（source=${last.source}、顯示卡記憶體 ${last.vram.length} 張、最吃 CPU ${last.topCpu ? last.topCpu.length : 0} 個）`)
      console.log('全部通過')
      finish(0)
    }
  }
})
child.on('exit', (code) => finish(1, `探測程式自己結束了（代碼 ${code}），收到 ${lines.length} 行`))
