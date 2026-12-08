'use strict'

/**
 * 讀寫 zip（造型包的 .pawpack 就是 zip，見 docs/skins.md「打包成一個檔案」）。
 * 不加套件：壓縮、解壓縮用 Node 內建的 zlib，zip 的目錄結構自己讀寫。
 * 只支援一般的 zip：不壓縮（stored）或 deflate；不支援加密、zip64、分割壓縮檔。
 *
 * 匯入的檔案是別人給的，當成不可信任的資料：
 * - 路徑不能是絕對路徑、磁碟代號、`..`，也不能有 Windows 檔名不能用的字；捷徑（symlink）略過
 * - 檔案數量、解開後的總大小有上限；解壓縮時邊解邊算，超過就停（檔頭寫的大小可能是假的）
 * - 每個檔案檢查 CRC，對不上就整個不要
 */

const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_END = 0x06054b50
const SIG_END64_LOCATOR = 0x07064b50
const FLAG_ENCRYPTED = 0x0001
const FLAG_UTF8 = 0x0800

/** 給使用者看的錯誤（訊息是中文，直接顯示）。 */
class ZipError extends Error {}

// ---------------------------------------------------------------- CRC32

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// ---------------------------------------------------------------- 讀

const utf8Strict = new TextDecoder('utf-8', { fatal: true })
const big5 = new TextDecoder('big5')

/** 檔名：有標 UTF-8 的照 UTF-8；沒標的（Windows 舊版的壓縮）先試 UTF-8，不行再用 Big5。 */
function decodeName(bytes, flags) {
  if (flags & FLAG_UTF8) return bytes.toString('utf8')
  try {
    return utf8Strict.decode(bytes)
  } catch (_) {
    return big5.decode(bytes)
  }
}

const BAD_CHARS = /[<>:"|?*\u0000-\u001f]/
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

/** zip 裡的路徑 → 安全的相對路徑（用 / 分開）；不安全的丟 ZipError。 */
function safeName(name) {
  const n = name.replace(/\\/g, '/')
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) throw new ZipError(`裡面有絕對路徑的檔案（${name}）`)
  const parts = n.split('/').filter((p) => p !== '' && p !== '.')
  for (const p of parts) {
    if (p === '..') throw new ZipError(`裡面有路徑跑到外面的檔案（${name}）`)
    if (BAD_CHARS.test(p) || RESERVED.test(p) || /[. ]$/.test(p)) throw new ZipError(`裡面有檔名不能用的檔案（${name}）`)
  }
  return parts.join('/')
}

/** 找最後面的 End of central directory（後面可能還接一段註解，最長 65535 bytes）。 */
function findEnd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff)
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_END) return i
  }
  throw new ZipError('不是 zip 檔，或檔案壞掉了')
}

/**
 * 讀出 zip 裡的檔案清單（還沒解壓縮）。
 * 回傳 [{ name（安全的相對路徑）, dir, link, method, flags, crc, csize, usize, offset }]。
 */
function listZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new ZipError('不是 zip 檔，或檔案壞掉了')
  const end = findEnd(buf)
  if (end >= 20 && buf.readUInt32LE(end - 20) === SIG_END64_LOCATOR) throw new ZipError('不支援 zip64（太大或檔案太多的壓縮檔）')
  if (buf.readUInt16LE(end + 4) !== 0 || buf.readUInt16LE(end + 6) !== 0) throw new ZipError('不支援分割的壓縮檔')
  const count = buf.readUInt16LE(end + 10)
  const cdSize = buf.readUInt32LE(end + 12)
  const cdOffset = buf.readUInt32LE(end + 16)
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError('不支援 zip64（太大或檔案太多的壓縮檔）')
  if (cdOffset + cdSize > end) throw new ZipError('zip 檔壞掉了（目錄的位置不對）')

  const entries = []
  let p = cdOffset
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || buf.readUInt32LE(p) !== SIG_CENTRAL) throw new ZipError('zip 檔壞掉了（目錄讀不懂）')
    const madeBy = buf.readUInt16LE(p + 4)
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const crc = buf.readUInt32LE(p + 16)
    const csize = buf.readUInt32LE(p + 20)
    const usize = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const external = buf.readUInt32LE(p + 38)
    const offset = buf.readUInt32LE(p + 42)
    if (p + 46 + nameLen > end) throw new ZipError('zip 檔壞掉了（目錄讀不懂）')
    const raw = decodeName(buf.subarray(p + 46, p + 46 + nameLen), flags)
    p += 46 + nameLen + extraLen + commentLen
    if (csize === 0xffffffff || usize === 0xffffffff || offset === 0xffffffff) throw new ZipError('不支援 zip64（太大或檔案太多的壓縮檔）')
    const dir = /[\\/]$/.test(raw)
    // 從 Unix 壓的 zip：外部屬性的高 16 位是檔案種類，0o120000 是捷徑
    const link = madeBy >> 8 === 3 && ((external >>> 16) & 0o170000) === 0o120000
    entries.push({ raw, name: dir || link ? raw : safeName(raw), dir, link, method, flags, crc, csize, usize, offset })
  }
  return entries
}

/** 讀一個檔案的內容（解壓縮、檢查大小和 CRC）。budget：最多還能解出多少 bytes。 */
function readEntry(buf, e, budget) {
  if (e.flags & FLAG_ENCRYPTED) throw new ZipError(`不支援加密的壓縮檔（${e.name}）`)
  if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== SIG_LOCAL) throw new ZipError(`zip 檔壞掉了（${e.name}）`)
  const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28)
  if (start + e.csize > buf.length) throw new ZipError(`zip 檔壞掉了（${e.name}）`)
  const packed = buf.subarray(start, start + e.csize)
  let data
  if (e.method === 0) {
    data = packed
  } else if (e.method === 8) {
    try {
      // 檔頭寫的大小可能是假的：最多只解到 budget + 1，超過就知道太大了
      data = zlib.inflateRawSync(packed, { maxOutputLength: Math.max(1, budget + 1) })
    } catch (err) {
      if (err.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) throw new ZipError('解開之後太大了')
      throw new ZipError(`zip 檔壞掉了（${e.name}）`)
    }
  } else {
    throw new ZipError(`不支援的壓縮方式（${e.name}）`)
  }
  if (data.length > budget) throw new ZipError('解開之後太大了')
  if (data.length !== e.usize || crc32(data) !== e.crc) throw new ZipError(`zip 檔壞掉了（${e.name} 的內容對不上）`)
  return data
}

/**
 * 把 zip（Buffer）解到 dest 資料夾（要是空的或還不存在）。
 * limits：{ files（最多幾個檔案）, bytes（解開後全部最多多大） }。
 * 資料夾、捷徑、Mac 壓縮多出來的 __MACOSX 略過。回傳解出來的檔案（相對路徑）。
 */
function extractZip(buf, dest, limits) {
  const entries = listZip(buf).filter((e) => !e.dir && !e.link && !/^__MACOSX(\/|$)/i.test(e.name))
  if (entries.length > limits.files) throw new ZipError(`檔案太多了（${entries.length} 個，上限 ${limits.files} 個）`)
  const declared = entries.reduce((s, e) => s + e.usize, 0)
  if (declared > limits.bytes) throw new ZipError(`解開之後太大了（${(declared / 1048576).toFixed(1)} MB，上限 ${limits.bytes / 1048576} MB）`)
  // 同一個名字（Windows 不分大小寫）、或一個是資料夾一個是檔案，都會互相蓋掉
  const seen = new Set()
  for (const e of entries) {
    const key = e.name.toLowerCase()
    if (!e.name) throw new ZipError(`裡面有檔名不能用的檔案（${e.raw}）`)
    if (seen.has(key)) throw new ZipError(`裡面有重複的檔名（${e.raw}）`)
    seen.add(key)
  }
  for (const e of entries) {
    const parts = e.name.toLowerCase().split('/')
    for (let i = 1; i < parts.length; i++) {
      if (seen.has(parts.slice(0, i).join('/'))) throw new ZipError(`裡面有重複的檔名（${e.raw}）`)
    }
  }

  const root = path.resolve(dest)
  fs.mkdirSync(root, { recursive: true })
  let used = 0
  const out = []
  for (const e of entries) {
    const data = readEntry(buf, e, limits.bytes - used)
    used += data.length
    const file = path.resolve(root, ...e.name.split('/'))
    if (!file.startsWith(root + path.sep)) throw new ZipError(`裡面有路徑跑到外面的檔案（${e.raw}）`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
    out.push(e.name)
  }
  return out
}

// ---------------------------------------------------------------- 寫

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const date = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return { time, date }
}

/**
 * 做一個 zip。files：[{ name（用 / 分開的相對路徑）, data（Buffer）, store（true 就不壓縮）, mtime }]。
 * 檔名一律標 UTF-8。
 */
function createZip(files) {
  if (files.length >= 0xffff) throw new ZipError('檔案太多了')
  const locals = []
  const centrals = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const crc = crc32(f.data)
    const packed = f.store ? f.data : zlib.deflateRawSync(f.data, { level: 9 })
    // 壓了反而變大就直接存
    const method = f.store || packed.length >= f.data.length ? 0 : 8
    const body = method === 0 ? f.data : packed
    const { time, date } = dosTime(f.mtime || new Date())

    const local = Buffer.alloc(30)
    local.writeUInt32LE(SIG_LOCAL, 0)
    local.writeUInt16LE(20, 4) // 解開要的版本 2.0
    local.writeUInt16LE(FLAG_UTF8, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(f.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, body)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(SIG_CENTRAL, 0)
    central.writeUInt16LE(20, 4) // 做的人：MS-DOS（FAT），版本 2.0
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(FLAG_UTF8, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(time, 12)
    central.writeUInt16LE(date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(f.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(0x20, 38) // 一般檔案（封存屬性）
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)

    offset += 30 + name.length + body.length
    if (offset > 0xfffffff0) throw new ZipError('太大了')
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(SIG_END, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

/** 一個資料夾裡的所有檔案（略過捷徑），PNG、JPG 本來就壓縮過，直接存。 */
function folderEntries(dir) {
  const files = []
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue
      const p = path.join(d, e.name)
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(p, r)
      else if (e.isFile()) {
        const st = fs.statSync(p)
        files.push({ name: r, data: fs.readFileSync(p), store: /\.(png|jpe?g)$/i.test(e.name), mtime: st.mtime })
      }
    }
  }
  walk(dir, '')
  return files
}

module.exports = { ZipError, crc32, listZip, extractZip, createZip, folderEntries }
