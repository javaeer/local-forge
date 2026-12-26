// ZIP 雕刻修复：不依赖（可能已损坏/缺失的）中央目录，直接扫描本地文件头
// `PK\x03\x04`，按头部声明的压缩方式与长度解压，并用 CRC-32 校验结果。
// 适用于中央目录被截断/覆盖、磁盘坏道导致 EOCD 丢失的 ZIP。
// 其余格式（tar/7z 等）由调用方回退到 archive.js 的尽力解压。
import { inflateSync } from 'fflate'

export const SIG_LOCAL = 0x04034b50
export const SIG_CENTRAL = 0x02014b50
export const SIG_EOCD = 0x06054b50
const MAX_ENTRY = 200 * 1024 * 1024 // 单条解压上限，防 zip bomb
const MAX_ENTRIES = 5000

// 标准 CRC-32（IEEE 802.3，多项式 0xEDB88320）
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(u8) {
  let c = 0xffffffff
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const u16 = (a, i) => a[i] | (a[i + 1] << 8)
const u32 = (a, i) => (a[i] | (a[i + 1] << 8) | (a[i + 2] << 16) | (a[i + 3] << 24)) >>> 0

function findNextSig(u8, from) {
  for (let i = from; i + 4 <= u8.length; i++) {
    if (u8[i] === 0x50 && u8[i + 1] === 0x4b) {
      const v = u32(u8, i)
      if (v === SIG_LOCAL || v === SIG_CENTRAL || v === SIG_EOCD) return i
    }
  }
  return -1
}

function decodeName(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // 老 ZIP 的 GBK 文件名：交给解码回退，保留原始字节的 latin1 表示避免抛错
    let s = ''
    for (const b of bytes) s += String.fromCharCode(b)
    return s
  }
}

function safeName(name) {
  return name.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.\.(\/|$)/g, '') || 'file'
}

/**
 * 雕刻扫描 ZIP 字节流。
 * @param {Uint8Array} u8
 * @returns {{ entries: {name:string,data:Uint8Array,size:number,method:number,crcOk:boolean,offset:number}[], skipped: number }}
 */
export function carveZip(u8) {
  const out = []
  const seen = new Set()
  let skipped = 0
  let offset = 0
  while (offset + 30 <= u8.length && out.length < MAX_ENTRIES) {
    if (u32(u8, offset) !== SIG_LOCAL) {
      offset += 1
      continue
    }
    const flags = u16(u8, offset + 6)
    const method = u16(u8, offset + 8)
    const crc = u32(u8, offset + 14)
    let compSize = u32(u8, offset + 18)
    const nameLen = u16(u8, offset + 26)
    const extraLen = u16(u8, offset + 28)
    const dataStart = offset + 30 + nameLen + extraLen
    if (dataStart > u8.length || nameLen === 0 || nameLen > 512 || extraLen > 4096) {
      skipped += 1
      offset += 4
      continue
    }
    const name = decodeName(u8.subarray(offset + 30, offset + 30 + nameLen))
    const hasDescriptor = (flags & 0x08) !== 0
    // 数据长度：头部有值则精确；带数据描述符（compSize=0）时用下一签名位置估算
    let dataEnd = compSize > 0 ? dataStart + compSize : -1
    if (dataEnd < 0 || dataEnd > u8.length) {
      const next = findNextSig(u8, dataStart)
      dataEnd = next < 0 ? u8.length : next
    }
    if (dataEnd <= dataStart || dataEnd - dataStart > MAX_ENTRY) {
      skipped += 1
      offset += 4
      continue
    }
    if (name.endsWith('/') || name.endsWith('\\')) {
      offset = dataEnd
      continue
    }
    let data = null
    const tryInflate = (end) => {
      const src = u8.subarray(dataStart, end)
      if (method === 0) return src.slice()
      if (method === 8) return inflateSync(src)
      return null // 其他压缩方法（bzip2/lzma 等）不在雕刻范围
    }
    if (method === 0 || method === 8) {
      try {
        data = tryInflate(dataEnd)
      } catch {
        // 数据描述符尾巴或尾部损坏：去掉 12/16 字节描述符再试一次
        for (const trim of [12, 16]) {
          if (dataEnd - trim > dataStart) {
            try {
              data = tryInflate(dataEnd - trim)
              if (data) break
            } catch {
              data = null
            }
          }
        }
      }
    }
    if (!data || data.length > MAX_ENTRY) {
      skipped += 1
      offset = Math.max(offset + 4, dataStart)
      continue
    }
    const crcOk = crc === 0 && hasDescriptor ? true : crc32(data) === crc
    const finalName = safeName(name)
    const key = finalName + ':' + offset
    if (!seen.has(key)) {
      seen.add(key)
      out.push({ name: finalName, data, size: data.length, method, crcOk, offset })
    }
    offset = dataEnd
  }
  return { entries: out, skipped }
}

// 文件是否以 ZIP 本地头开头（或包含 PK 签名，便于识别被附加头部的自解压包）
export function looksLikeZip(u8) {
  if (!u8 || u8.length < 4) return false
  if (u32(u8, 0) === SIG_LOCAL) return true
  return findNextSig(u8, 0) >= 0
}
