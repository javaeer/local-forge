// 纸锁移除 · 执行层（浏览器运行）。
// 把 paperlock-core.js 的纯变换结果真正打包成可下载文件。
// 三种纸锁：
//   1. OOXML（docx/xlsx/pptx）保护节点移除 —— fflate 解/压，逐部件改 XML
//   2. ZIP 伪加密 —— 清 GPBF bit0，zip.js 验证可解压
//   3. PDF 权限锁 —— qpdf(WASM) --decrypt（空用户密码即可打开时生效）
//
// 错误统一用 code（供视图映射五语文案），不硬编码中文：
//   notOoxml / noProtection / zipStructure / zipNoEncryption / zipNotFake / zipEmpty
//   zipVerifyFailed / pdfNotEncrypted / pdfNeedsPassword / pdfDecryptFailed / unsupported
//
// 全程内存处理，零上传。所有函数返回 {blob, name, kind, ...}，供视图下载。

import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { ZipReader, BlobReader, BlobWriter } from '@zip.js/zip.js'
import { qpdfDecrypt } from './qpdf.js'
import {
  stripOoxmlProtectionXml, isProtectionPart, isOoxmlName,
  analyzeZipFlags, clearZipEncryptionFlag, looksLikeFakeEncryption,
} from './paperlock-core.js'

const baseNoExt = (name) => String(name || 'file').replace(/\.[^.]+$/, '')
const extOf = (name) => String(name || '').split('.').pop().toLowerCase()

function fail(code, detail) {
  const e = new Error(code)
  e.code = code
  if (detail) e.detail = detail
  return e
}

function latin1(bytes) {
  let s = ''
  const CH = 8192
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + CH)))
  }
  return s
}

/**
 * 尝试移除 OOXML 文档保护（修改标记/只读/工作表/VBA 锁）。
 * 仅在「内容未加密」时有效——真加密的 OOXML 是 OLE 容器，不是 zip，会在解析阶段失败。
 * @returns {Promise<{blob:Blob, name:string, kind:'ooxml', removed:number, parts:string[]}>}
 */
export async function stripOoxml(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let entries
  try {
    entries = unzipSync(bytes)
  } catch {
    throw fail('notOoxml')
  }
  const parts = []
  let removed = 0
  for (const path of Object.keys(entries)) {
    if (!isProtectionPart(path)) continue
    const text = strFromU8(entries[path])
    const r = stripOoxmlProtectionXml(text)
    if (r.removed > 0) {
      entries[path] = strToU8(r.xml)
      removed += r.removed
      parts.push(path)
    }
  }
  if (!removed) throw fail('noProtection')
  const out = zipSync(entries, { level: 6 })
  return {
    blob: new Blob([out], { type: 'application/octet-stream' }),
    name: `${baseNoExt(file.name)}-unlocked.${extOf(file.name)}`,
    kind: 'ooxml', removed, parts,
  }
}

/**
 * 移除 ZIP 伪加密标志并验证可解压。
 * 真加密（AES/ZipCrypto）清位后 getData 仍会失败——明确报错，不产出损坏文件。
 * @returns {Promise<{blob:Blob, name:string, kind:'zip-fake', cleared:number}>}
 */
export async function stripZipFakeEncryption(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const info = analyzeZipFlags(bytes)
  if (!info.ok) throw fail('zipStructure')
  if (!info.encryptedCount) throw fail('zipNoEncryption')
  if (!looksLikeFakeEncryption(info)) throw fail('zipNotFake')

  const { bytes: cleared, cleared: n } = clearZipEncryptionFlag(bytes)
  if (!n) throw fail('zipNoEncryption')

  // 验证：清位后必须能无密码读出至少一个条目，否则视为真加密，拒绝产出。
  const reader = new ZipReader(new BlobReader(new Blob([cleared])), { password: undefined })
  try {
    const list = await reader.getEntries()
    const first = list.find((e) => !e.directory)
    if (!first) throw fail('zipEmpty')
    await first.getData(new BlobWriter())
  } catch (e) {
    if (e.code) throw e
    throw fail('zipVerifyFailed')
  } finally {
    await reader.close().catch(() => {})
  }

  return {
    blob: new Blob([cleared], { type: 'application/zip' }),
    name: `${baseNoExt(file.name)}-unlocked.zip`,
    kind: 'zip-fake', cleared: n,
  }
}

/**
 * 移除 PDF 权限锁（打印/复制/编辑限制）。
 * 用 qpdf --decrypt --password=（空用户密码）产出真正无加密的副本；
 * 若 PDF 需要打开密码，qpdf 会报密码错误 → 引导走「密码恢复 / 已知密码解密」。
 * @returns {Promise<{blob:Blob, name:string, kind:'pdf-perms'}>}
 */
export async function stripPdfPermissions(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const head = latin1(bytes.subarray(0, Math.min(bytes.length, 4 * 1024 * 1024)))
  if (!/\/Encrypt\b/.test(head)) throw fail('pdfNotEncrypted')
  try {
    const out = await qpdfDecrypt(bytes, '')
    return {
      blob: new Blob([out], { type: 'application/pdf' }),
      name: `${baseNoExt(file.name)}-unlocked.pdf`,
      kind: 'pdf-perms',
    }
  } catch (e) {
    if (e.code === 'wrongPassword') throw fail('pdfNeedsPassword')
    if (e.code === 'pdfDecryptFailed') throw fail('pdfDecryptFailed', e.detail)
    throw e
  }
}

/**
 * 对一份文件尝试所有适用的纸锁移除方式，按扩展名分派。
 * @returns {Promise<{blob:Blob, name:string, kind:string, removed?:number, parts?:string[], cleared?:number}>}
 */
export async function stripApplicable(file) {
  const name = String(file.name || '').toLowerCase()
  if (name.endsWith('.pdf')) return stripPdfPermissions(file)
  if (isOoxmlName(name)) return stripOoxml(file)
  if (name.endsWith('.zip')) return stripZipFakeEncryption(file)
  throw fail('unsupported')
}
