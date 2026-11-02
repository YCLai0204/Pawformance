'use strict'

const { EventEmitter } = require('events')
const { spawn } = require('child_process')

const POLL_MS = 40      // 多久讀一次按鍵狀態（一般打字一下按住約 80ms，讀這麼密才不會漏掉）
const REPORT_EVERY = 6  // 讀幾次回報一次（約 0.24 秒）
const DISTINCT_MS = 2500 // 「最近按過幾種不同的鍵」看多久

/**
 * 常駐的 PowerShell：用 Windows 內建的 user32 GetAsyncKeyState 讀鍵盤，給吉祥物知道使用者是不是在一直打字。
 * 跟 window-watcher.js 一樣沒有原生 npm 套件，Add-Type 用的是每台 Windows 都有的 .NET Framework。
 *
 * **只數次數，不記錄按了哪個鍵**：每行輸出「這段時間新按下去幾下 最近 2.5 秒內按過幾種不同的鍵」兩個數字，
 * 沒按鍵就不輸出。按住不放（自動重複）只算一下；不同的鍵有幾種是用來分辨打字和打遊戲
 * （打遊戲多半一直按 WASD 那幾個，打字會用到很多不同的鍵）。
 * 滑鼠按鍵（VK 1–6）不算；Shift / Ctrl / Alt 只算分左右的那幾個，不然按一下會算兩下。
 */
const SOURCE = String.raw`
using System;
using System.Runtime.InteropServices;

public static class MonitorCpuKeys {
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO p);

  static readonly bool[] down = new bool[256];
  static readonly long[] lastPress = new long[256];
  static uint lastInput;

  static long Now() { return DateTime.UtcNow.Ticks / 10000; }

  static bool Counted(int vk) {
    return vk >= 0x08 && vk <= 0xFE && vk != 0x10 && vk != 0x11 && vk != 0x12;
  }

  // 這次新按下去幾個鍵（上次讀的時候還沒按著的）
  public static int Poll() {
    // 從上次到現在完全沒有鍵盤滑鼠動作（按下、放開都算），按鍵狀態不會變，整輪跳過
    var li = new LASTINPUTINFO();
    li.cbSize = 8;
    if (GetLastInputInfo(ref li)) {
      if (li.dwTime == lastInput) return 0;
      lastInput = li.dwTime;
    }
    int n = 0;
    long now = Now();
    for (int vk = 0x08; vk <= 0xFE; vk++) {
      if (!Counted(vk)) continue;
      bool d = (GetAsyncKeyState(vk) & 0x8000) != 0;
      if (d && !down[vk]) { n++; lastPress[vk] = now; }
      down[vk] = d;
    }
    return n;
  }

  // 最近 ms 毫秒內按過幾種不同的鍵
  public static int Distinct(long ms) {
    long now = Now();
    int n = 0;
    for (int vk = 0; vk < 256; vk++) if (lastPress[vk] > 0 && now - lastPress[vk] <= ms) n++;
    return n;
  }

  // 整個迴圈都在這裡跑，PowerShell 不用每 40ms 直譯一次（CPU 少很多）。
  // 父程序（Electron）不見了就丟出例外結束：沒按鍵時不會輸出，靠寫入失敗發現不了
  public static void Run(int parent, int pollMs, int reportEvery, long distinctMs) {
    int acc = 0, i = 0, tick = 0;
    while (true) {
      acc += Poll();
      if (++i >= reportEvery) {
        if (acc > 0) {
          Console.Out.WriteLine(acc + " " + Distinct(distinctMs));
          Console.Out.Flush();
        }
        acc = 0;
        i = 0;
        if (++tick % 20 == 0) System.Diagnostics.Process.GetProcessById(parent);
      }
      System.Threading.Thread.Sleep(pollMs);
    }
  }
}
`

const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `Add-Type -TypeDefinition @'\n${SOURCE}\n'@`,
  `[MonitorCpuKeys]::Run([int]$env:MONITOR_CPU_PARENT, ${POLL_MS}, ${REPORT_EVERY}, ${DISTINCT_MS})`,
].join('\n')

class KeyWatcher extends EventEmitter {
  constructor() {
    super()
    this._child = null
    this._running = false
    this._failures = 0
    this._restartTimer = null
  }

  start() {
    if (this._running || process.platform !== 'win32') return
    this._running = true
    this._spawn()
  }

  stop() {
    if (!this._running) return
    this._running = false
    clearTimeout(this._restartTimer)
    if (this._child) {
      this._child.removeAllListeners()
      try { this._child.kill() } catch (_) { /* 已經結束了 */ }
      this._child = null
    }
  }

  _spawn() {
    let child
    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
        { windowsHide: true, env: { ...process.env, MONITOR_CPU_PARENT: String(process.pid) } }
      )
    } catch (_) {
      return
    }
    this._child = child

    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      let nl
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const [count, distinct] = buffer.slice(0, nl).trim().split(/\s+/).map(Number)
        buffer = buffer.slice(nl + 1)
        if (!(count > 0)) continue // 壞掉的一行就跳過
        this._failures = 0
        this.emit('keys', { count, distinct: distinct || 0 })
      }
      if (buffer.length > 64 * 1024) buffer = ''
    })
    child.stderr.on('data', () => {})
    child.on('exit', () => {
      this._child = null
      if (!this._running) return
      // 掛掉就重開；一直失敗（例如被防毒擋掉 Add-Type）就慢慢放棄，只是看不到打字的動作
      this._failures++
      if (this._failures > 5) return
      this._restartTimer = setTimeout(() => this._spawn(), 3000 * this._failures)
    })
  }
}

module.exports = { KeyWatcher }
