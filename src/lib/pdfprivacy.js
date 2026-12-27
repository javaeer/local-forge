// PDF 元数据清理（纯模块：只依赖 pdf-lib，入参/出参均为 Uint8Array，Node 可直接单测）。
// 清空 Info 字典全部键（Title/Author/Subject/Keywords/Creator/Producer 及自定义项如
// Company/Manager），并删除 Catalog 的 /Metadata（XMP 流）；/ID 保持不动（个别阅读器兼容）。
import { PDFDocument, PDFName, PDFDict, PDFString, PDFHexString } from 'pdf-lib'

function toBytes(input) {
  if (input instanceof Uint8Array) return input
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  return new Uint8Array(input)
}

function infoDictOf(doc) {
  const ref = doc.context.trailerInfo && doc.context.trailerInfo.Info
  if (!ref) return null
  try { return doc.context.lookup(ref, PDFDict) } catch { return null }
}

function decodeText(obj) {
  if (!obj) return ''
  try {
    if (obj instanceof PDFString || obj instanceof PDFHexString) return obj.decodeText()
    return String(obj.toString ? obj.toString() : obj)
  } catch { return '' }
}

function loadDoc(bytes) {
  return PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: false })
}

// 清理元数据：Info 全键清空 + 删 XMP，保留页面结构与书签表单（原地改字典，不重建页面）。
export async function cleanPdfMeta(input) {
  const src = toBytes(input)
  let doc
  try {
    doc = await loadDoc(src)
  } catch (e) {
    const raw = String((e && e.message) || e)
    if (/encrypt/i.test(raw)) {
      const err = new Error('PDF 已加密，请先到「文档解锁」移除密码后再清理')
      err.code = 'pdfEncrypted'
      throw err
    }
    const err = new Error('PDF 解析失败：' + raw)
    err.code = 'pdfParseFailed'
    throw err
  }
  const infoRef = doc.context.trailerInfo && doc.context.trailerInfo.Info
  const info = infoDictOf(doc)
  if (info) for (const k of info.keys()) info.delete(k)
  // 清空键后连 /Info 引用与对象一起摘掉，避免空字典与残留对象被写回
  if (infoRef) {
    delete doc.context.trailerInfo.Info
    if (typeof infoRef.objectNumber === 'number' && typeof doc.context.delete === 'function') doc.context.delete(infoRef)
  }
  const cat = doc.catalog
  const metaName = PDFName.of('Metadata')
  if (cat.has(metaName)) {
    const metaRef = cat.get(metaName)
    cat.delete(metaName)
    // 仅删引用不够：未引用的 XMP 流对象仍会被 pdf-lib 写进文件，必须从上下文删除
    if (metaRef && typeof metaRef.objectNumber === 'number' && typeof doc.context.delete === 'function') doc.context.delete(metaRef)
  }
  // load 与 save 都必须 updateMetadata:false：默认 true 会把 Producer(pdf-lib) 与 ModDate 补回来
  const out = await doc.save({ useObjectStreams: true, updateMetadata: false })
  return out instanceof Uint8Array ? out : new Uint8Array(out)
}

// 读取元数据摘要（UI 展示「将清除的项目」与清理前后对照）。
export async function summarizePdfMeta(input) {
  const src = toBytes(input)
  const doc = await loadDoc(src)
  const info = infoDictOf(doc)
  const custom = []
  if (info) {
    const standard = new Set(['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped'])
    for (const k of info.keys()) {
      const name = k.decodeText()
      if (!standard.has(name)) custom.push({ key: name, value: decodeText(info.get(k)) })
    }
  }
  return {
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: doc.getKeywords() || '',
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    creationDate: doc.getCreationDate() ? doc.getCreationDate().toISOString() : '',
    modDate: doc.getModificationDate() ? doc.getModificationDate().toISOString() : '',
    custom,
    hasXmp: doc.catalog.has(PDFName.of('Metadata')),
    pages: doc.getPageCount(),
  }
}
