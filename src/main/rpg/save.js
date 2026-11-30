'use strict'

/**
 * 冒險模式的存檔：%APPDATA%\Pawformance\rpg.json，跟 settings.json 分開。
 * 寫的時候先寫成 rpg.json.tmp 再改名，寫到一半斷電也不會把存檔弄壞；改名前把上一版留成 rpg.json.bak。
 * 讀不到（壞掉、不存在）的話改讀備份。
 */

const fs = require('fs')
const path = require('path')

const FILE = 'rpg.json'
const DEV_FILE = 'rpg-dev.json'

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (_) {
    return null
  }
}

function loadSave(dir, dev) {
  const main = path.join(dir, dev ? DEV_FILE : FILE)
  return readJson(main) || readJson(`${main}.bak`)
}

function writeSave(dir, data, dev) {
  const main = path.join(dir, dev ? DEV_FILE : FILE)
  const tmp = `${main}.tmp`
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(data))
    if (fs.existsSync(main)) fs.copyFileSync(main, `${main}.bak`)
    fs.renameSync(tmp, main)
    return true
  } catch (err) {
    console.error('[rpg] 存檔失敗：', err)
    return false
  }
}

module.exports = { loadSave, writeSave }
