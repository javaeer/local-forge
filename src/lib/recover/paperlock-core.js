// 纸锁移除 · 纯逻辑核心（零依赖，Node 可直接单测）。
//
// 「纸锁」= 内容其实没加密，只在文件里挂了一个可擦除的标志位/校验器：
//   · OOXML（docx/xlsx/pptx）：settings.xml / workbook.xml / sheet*.xml 里的
//     <documentProtection> <workbookProtection> <sheetProtection> <modifyVerifier> 等节点
//   · ZIP 伪加密：general purpose bit flag 的 bit0 被置位，但数据并未加密，
//     清掉该位即可正常解压（真 AES/ZipCrypto 不受影响，清位后仍会因校验失败被拒绝）
//   · PDF 权限：owner 密码设置的打印/复制限制（内容未加密），pdf-lib 重新保存即可
//
// 本文件只做「字节/文本变换」，不碰 DOM、不发请求、不写文件。执行层 paperlock.js
// 负责把这里的结果真正打包成可下载文件。
//
// 来源：LocalForge 自研；原理参考 office-password-toolkit (Apache-2.0) 的 STRIP 层。

import { unzipSync, strFromU8 } from 'fflate'

/** OOXML 保护节点（含命名空间前缀与自闭合/成对两种形态） */
const OOXML_PROTECTION_PATTERNS = [
  /<(?:\w+:)?documentProtection\b[^>]*>/gi,
  /<\/(?:\w+:)?documentProtection\s*>/gi,
  /<(?:\w+:)?workbookProtection\b[^>]*>/gi,
  /<\/(?:\w+:)?workbookProtection\s*>/gi,
  /<(?:\w+:)?sheetProtection\b[^>]*>/gi,
  /<\/(?:\w+:)?sheetProtection\s*>/gi,
  /<(?:\w+:)?modifyVerifier\b[^>]*>/gi,
  /<\/(?:\w+:)?modifyVerifier\s*>/gi,
  /<(?:\w+:)?writeProtection\b[^>]*>/gi,
  /<\/(?:\w+:)?writeProtection\s*>/gi,
  /<(?:\w+:)?fileSharing\b[^>]*>/gi,
  /<\/(?:\w+:)?fileSharing\s*>/gi,
]

/** 从 OOXML 部件文本中移除保护节点，返回 {xml, removed} */
export function stripOoxmlProtectionXml(xml) {
  let out = String(xml)
  let removed = 0
  for (const re of OOXML_PROTECTION_PATTERNS) {
    out = out.replace(re, () => { removed++; return '' })
  }
  return { xml: out, removed }
}

/** 是否为 OOXML 容器（=.zip 结构 + 特定扩展名） */
export function isOoxmlName(name) {
  return /\.(docx|dotx|docm|dotm|xlsx|xltx|xlsm|xltm|pptx|potx|pptm)$/i.test(String(name || ''))
}

/** OOXML 中值得扫描保护节点的部件（其余部件跳过以省时） */
export function isProtectionPart(name) {
  const n = String(name || '').toLowerCase()
  return n === 'word/settings.xml'
    || n === 'xl/workbook.xml'
    || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)
    || n === 'ppt/presentation.xml'
}

/* ---------------- ZIP general purpose bit flag ---------------- */

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50

function u32(b, p) {
  return ((b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0)
}

function findEocd(b) {
  // EOCD 位于末尾，注释最长 65535 字节，固定部分 22 字节。
  const min = Math.max(0, b.length - 22 - 65535)
  for (let p = b.length - 22; p >= min; p--) {
    if (u32(b, p) === SIG_EOCD) return p
  }
  return -1
}

function decodeName(b, p, len) {
  let s = ''
  for (let i = 0; i < len; i++) s += String.fromCharCode(b[p + i])
  return s
}

/**
 * 解析 ZIP 条目的加密标志位（不做解压，纯读头）。
 * 返回 {ok, count, entries:[{name, gpf, localGpf, method, localOff, centralOff}], encryptedCount}
 */
export function analyzeZipFlags(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const eocd = findEocd(b)
  if (eocd < 0) return { ok: false, reason: 'no-eocd', count: 0, entries: [], encryptedCount: 0 }
  const count = b[eocd + 10] | (b[eocd + 11] << 8)
  const cdOff = u32(b, eocd + 16)
  const entries = []
  let p = cdOff
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || u32(b, p) !== SIG_CENTRAL) break
    const gpf = b[p + 8] | (b[p + 9] << 8)
    const method = b[p + 10] | (b[p + 11] << 8)
    const localOff = u32(b, p + 42)
    const localGpf = (localOff + 8 <= b.length && u32(b, localOff) === SIG_LOCAL)
      ? (b[localOff + 6] | (b[localOff + 7] << 8))
      : 0
    const nameLen = b[p + 28] | (b[p + 29] << 8)
    const extraLen = b[p + 30] | (b[p + 31] << 8)
    const commentLen = b[p + 32] | (b[p + 33] << 8)
    const name = decodeName(b, p + 46, nameLen)
    entries.push({ name, gpf, localGpf, method, localOff, centralOff: p })
    p += 46 + nameLen + extraLen + commentLen
  }
  const encryptedCount = entries.filter((e) => (e.gpf & 1) || (e.localGpf & 1)).length
  return { ok: true, count: entries.length, entries, encryptedCount }
}

/**
 * 清掉 ZIP 条目的 GPBF bit0（伪加密标志），返回新字节数组。
 * 注意：真加密（AES/ZipCrypto）清位后仍无法解压，校验会失败——所以这一步是安全的。
 * @returns {{bytes:Uint8Array, cleared:number, ok:boolean, entries:number}}
 */
export function clearZipEncryptionFlag(bytes) {
  const out = new Uint8Array(bytes || [])
  const info = analyzeZipFlags(out)
  if (!info.ok) return { bytes: out, cleared: 0, ok: false, entries: 0 }
  let cleared = 0
  for (const e of info.entries) {
    if (e.gpf & 1) { out[e.centralOff + 8] &= 0xfe; cleared++ }
    if (e.localGpf & 1) { out[e.localOff + 6] &= 0xfe; cleared++ }
  }
  return { bytes: out, cleared, ok: true, entries: info.entries.length }
}

/**
 * 判断一份「加密标志」是否像伪加密：所有被标记加密的条目都只是 bit0，
 * 且没有 strong-encryption 标志（bit6），压缩方法为 store(0)/deflate(8)。
 * 真判定仍需清位后实际解压验证（执行层做），这里只做快速筛选。
 */
export function looksLikeFakeEncryption(info) {
  if (!info || !info.ok || !info.encryptedCount) return false
  return info.entries.every((e) => {
    if (!((e.gpf & 1) || (e.localGpf & 1))) return true
    if (e.gpf & 0x40) return false // strong encryption
    return e.method === 0 || e.method === 8
  })
}


/**
 * 扫描 OOXML 容器里真实存在的保护节点（同步，只解压需要的部件）。
 * @returns {{removed:number, parts:string[]}|null}
 */
export function detectOoxmlPaperLock(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  let entries
  try {
    entries = unzipSync(b, { filter: (f) => isProtectionPart(f.name) })
  } catch {
    return null
  }
  const parts = []
  let removed = 0
  for (const path of Object.keys(entries)) {
    const r = stripOoxmlProtectionXml(strFromU8(entries[path]))
    if (r.removed > 0) { removed += r.removed; parts.push(path) }
  }
  return removed ? { removed, parts } : null
}

/**
 * 判断是否为「伪加密 ZIP」：加密标志置位，但清除标志后能正常解压出真实内容。
 * 真正的 ZipCrypto/AES 加密数据清位后解压会失败，因此不会误判。
 */
export function isFakeEncryptedZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const info = analyzeZipFlags(b)
  if (!info.ok || !info.encryptedCount) return false
  if (!looksLikeFakeEncryption(info)) return false
  const { bytes: cleared } = clearZipEncryptionFlag(b)
  let checked = false
  try {
    unzipSync(cleared, {
      filter: (f) => {
        if (checked || f.name.endsWith('/')) return false
        checked = true
        return true
      },
    })
    return checked
  } catch {
    return false
  }
}
