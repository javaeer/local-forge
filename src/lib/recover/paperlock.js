// 纸锁移除 · 执行层（浏览器运行）。
// 把 paperlock-core.js 的纯变换结果真正打包成可下载文件。
// 三种纸锁：
//   1. OOXML（docx/xlsx/pptx）保护节点移除 —— fflate 解/压，逐部件改 XML
//   2. ZIP 伪加密 —— 清 GPBF bit0，zip.js 验证可解压
//   3. PDF 权限锁 —— pdf-lib ignoreEncryption 载入再存（内容未加密时有效）
//
// 全程内存处理，零上传。所有函数返回 {blob, name, detail}，供视图下载。

import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { ZipReader, BlobReader, BlobWriter } from '@zip.js/zip.js'
import { PDFDocument } from 'pdf-lib'
import {
  stripOoxmlProtectionXml, isProtectionPart, isOoxmlName,
  analyzeZipFlags, clearZipEncryptionFlag, looksLikeFakeEncryption,
} from './paperlock-core.js'

const baseNoExt = (name) => String(name || 'file').replace(/\.[^.]+$/, '')
const extOf = (name) => String(name || '').split('.').pop().toLowerCase()

/**
 * 尝试移除 OOXML 文档保护（修改标记/只读/工作表/VBA 锁）。
 * 仅在「内容未加密」时有效——真加密的 OOXML 是 OLE 容器，不是 zip，会在解析阶段失败。
 * @returns {Promise<{blob:Blob, name:string, removed:number, parts:string[]}>}
 */
export async function stripOoxml(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let entries
  try {
    entries = unzipSync(bytes)
  } catch {
    throw new Error('这不是 OOXML（zip 容器）文件——若是真加密的 Office 文档，保护无法靠移除标记解除。')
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
  if (!removed) throw new Error('未发现可移除的保护标记（文档可能未受保护，或使用了真加密）。')
  const out = zipSync(entries, { level: 6 })
  return {
    blob: new Blob([out], { type: 'application/octet-stream' }),
    name: `${baseNoExt(file.name)}-unlocked.${extOf(file.name)}`,
    removed, parts,
  }
}

/**
 * 移除 ZIP 伪加密标志并验证可解压。
 * 真加密（AES/ZipCrypto）清位后 getData 仍会失败——这里会明确报错，不产出损坏文件。
 * @returns {Promise<{blob:Blob, name:string, cleared:number}>}
 */
export async function stripZipFakeEncryption(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const info = analyzeZipFlags(bytes)
  if (!info.ok) throw new Error('无法读取 ZIP 结构。')
  if (!info.encryptedCount) throw new Error('该 ZIP 没有加密标志（无需处理）。')
  if (!looksLikeFakeEncryption(info)) throw new Error('检测到强加密标志，这不是伪加密，无法靠清标志解除。')

  const { bytes: cleared, cleared: n } = clearZipEncryptionFlag(bytes)
  if (!n) throw new Error('没有可清除的加密标志。')

  // 验证：清位后必须能无密码读出至少一个条目，否则视为真加密，拒绝产出。
  const reader = new ZipReader(new BlobReader(new Blob([cleared])), { password: undefined })
  try {
    const list = await reader.getEntries()
    const first = list.find((e) => !e.directory)
    if (!first) throw new Error('ZIP 内无文件条目。')
    await first.getData(new BlobWriter())
  } catch (e) {
    throw new Error('清标志后仍无法解压——这是真加密 ZIP，不是伪加密，未产出文件。')
  } finally {
    await reader.close().catch(() => {})
  }

  return {
    blob: new Blob([cleared], { type: 'application/zip' }),
    name: `${baseNoExt(file.name)}-unlocked.zip`,
    cleared: n,
  }
}

/**
 * 移除 PDF 权限锁（打印/复制/编辑限制；内容本身未用用户密码加密时有效）。
 * pdf-lib 的 ignoreEncryption 可在不知 owner 密码时载入并另存为无权限副本。
 * @returns {Promise<{blob:Blob, name:string, note:string}>}
 */
export async function stripPdfPermissions(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let doc
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  } catch (e) {
    throw new Error('无法载入该 PDF（可能是真加密且内容不可读）：' + (e.message || e))
  }
  try {
    const saved = await doc.save({ useObjectStreams: true })
    return {
      blob: new Blob([saved], { type: 'application/pdf' }),
      name: `${baseNoExt(file.name)}-unlocked.pdf`,
      note: '已另存为无权限副本；若原文件用了打开密码且内容真加密，此操作不会成功解密内容。',
    }
  } catch (e) {
    throw new Error('另存失败：' + (e.message || e))
  }
}

/**
 * 对一份文件尝试所有适用的纸锁移除方式，按扩展名分派。
 * @returns {Promise<{blob:Blob, name:string, detail:string}>}
 */
export async function stripApplicable(file) {
  const name = String(file.name || '').toLowerCase()
  if (name.endsWith('.pdf')) {
    const r = await stripPdfPermissions(file)
    return { ...r, detail: r.note }
  }
  if (isOoxmlName(name)) {
    const r = await stripOoxml(file)
    return { ...r, detail: `已移除 ${r.removed} 处保护标记：${r.parts.join(', ')}` }
  }
  if (name.endsWith('.zip')) {
    const r = await stripZipFakeEncryption(file)
    return { ...r, detail: `已清除 ${r.cleared} 处伪加密标志` }
  }
  throw new Error('该格式暂不支持纸锁移除（当前支持 docx/xlsx/pptx、zip、pdf）。')
}
