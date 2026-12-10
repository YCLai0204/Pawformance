// 語法檢查：src、scripts 底下每一個 .js 都用 node --check 解析一次（不執行），寫錯括號、少逗號這類錯誤在這裡就抓得到。
// 畫面那邊的檔案（src/renderer）是瀏覽器的一般 script，不是模組，node --check 一樣能解析。
// 用法：node scripts/check-syntax.js
'use strict'

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const ROOT = path.join(__dirname, '..')

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith('.js')) out.push(p)
  }
  return out
}

const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'scripts'))]
let bad = 0
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' })
  } catch (err) {
    bad++
    console.error(`✗ ${path.relative(ROOT, f)}\n${String(err.stderr || err.message).trim()}\n`)
  }
}
if (bad) {
  console.error(`${bad} 個檔案有語法錯誤`)
  process.exit(1)
}
console.log(`${files.length} 個檔案語法 OK`)
console.log('全部通過')
