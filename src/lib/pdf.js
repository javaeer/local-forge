// PDF 处理（纯前端，基于 pdf-lib）。
// 压缩：copyPages 重建 + 对象流去重/压缩，减小体积；不重压缩内嵌图片，文本/已压缩型 PDF 降幅有限属正常。
import { PDFDocument } from 'pdf-lib'

export async function compressPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, src.getPageIndices())
  pages.forEach((p) => out.addPage(p))
  const saved = await out.save({ useObjectStreams: true, objectsPerTick: 200 })
  const name = (file.name.replace(/\.pdf$/i, '') || 'doc') + '-compressed.pdf'
  return { blob: new Blob([saved], { type: 'application/pdf' }), name, inSize: bytes.length, outSize: saved.length }
}

// 合并多个 PDF 为一个
export async function mergePdf(files, { onprogress } = {}) {
  const out = await PDFDocument.create()
  let n = 0
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer())
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
    const pages = await out.copyPages(doc, doc.getPageIndices())
    pages.forEach((p) => out.addPage(p))
    n++
    if (onprogress) onprogress(Math.round((n / files.length) * 100))
  }
  const saved = await out.save({ useObjectStreams: true, objectsPerTick: 200 })
  return { blob: new Blob([saved], { type: 'application/pdf' }), name: 'merged.pdf', count: files.length, size: saved.length }
}

// 拆分：每页输出一个独立 PDF，返回可逐个下载的部件列表
export async function splitPdf(file, { onprogress } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const indices = src.getPageIndices()
  const parts = []
  for (let i = 0; i < indices.length; i++) {
    const out = await PDFDocument.create()
    const [p] = await out.copyPages(src, [indices[i]])
    out.addPage(p)
    const saved = await out.save({ useObjectStreams: true, objectsPerTick: 200 })
    parts.push({ blob: new Blob([saved], { type: 'application/pdf' }), name: `${file.name.replace(/\.pdf$/i, '')}-p${i + 1}.pdf` })
    if (onprogress) onprogress(Math.round(((i + 1) / indices.length) * 100))
  }
  return parts
}

// 页码范围解析："1-3,5,8-10" → [1,2,3,5,8,9,10]；从 1 开始、闭区间、去重排序、越界报错
export function parsePageRange(input, total) {
  // 归一化「4 - 6」「4~6」这类带空格的连字符写法
  const s = String(input || '').trim().replace(/\s*[-–—~]\s*/g, '-')
  if (!s) throw new Error('页码范围为空')
  const pages = new Set()
  for (const part of s.split(/[,，、;；\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–—~]\s*(\d+))?$/.exec(part)
    if (!m) throw new Error('页码范围格式无效：' + part)
    const a = parseInt(m[1], 10)
    const b = m[2] ? parseInt(m[2], 10) : a
    if (a < 1 || b < a) throw new Error('页码范围无效：' + part)
    if (Number.isInteger(total) && total > 0 && b > total) throw new Error(`页码超出总页数 ${total}：${part}`)
    // 单段过大时限制数量，避免误输入 1-999999 内存爆炸
    if (b - a > 2000) throw new Error('单段范围过大：' + part)
    for (let i = a; i <= b; i++) pages.add(i)
  }
  if (!pages.size) throw new Error('页码范围为空')
  return [...pages].sort((x, y) => x - y)
}

function rangeSlug(nums) {
  const parts = []
  let start = nums[0]
  let prev = nums[0]
  for (let i = 1; i <= nums.length; i++) {
    const cur = nums[i]
    if (cur !== prev + 1) {
      parts.push(start === prev ? String(start) : `${start}-${prev}`)
      start = cur
    }
    prev = cur
  }
  return parts.join('_')
}

// 按页码范围提取：复制选中页重建 PDF
export async function extractPdfPages(file, rangeInput, { onprogress } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const total = src.getPageCount()
  const nums = parsePageRange(rangeInput, total)
  const out = await PDFDocument.create()
  const copied = await out.copyPages(src, nums.map((n) => n - 1))
  copied.forEach((p) => out.addPage(p))
  if (onprogress) onprogress(60)
  const saved = await out.save({ useObjectStreams: true, objectsPerTick: 200 })
  if (onprogress) onprogress(100)
  const base = file.name.replace(/\.pdf$/i, '') || 'doc'
  return {
    blob: new Blob([saved], { type: 'application/pdf' }),
    name: `${base}-p${rangeSlug(nums)}.pdf`,
    pages: nums,
    total,
    size: saved.length,
  }
}

// 浏览器内自检（供回显层调用）：覆盖合并/拆分/压缩/pdf.js 预览加载。
// 返回统一结构 { module, items:[{id,title,ok,detail?,error?}] } —— 任何子测试失败都原样记录错误。
export async function selfTest() {
  const items = []
  const T = async (id, title, fn) => {
    try {
      const detail = await fn()
      items.push({ id, title, ok: true, detail })
    } catch (e) {
      items.push({ id, title, ok: false, error: { message: e.message, stack: e.stack } })
    }
  }
  const mk = async (label) => {
    const d = await PDFDocument.create()
    d.addPage([200, 200]).drawText(label)
    const bytes = await d.save()
    return new File([bytes], label + '.pdf')
  }

  await T('merge', 'PDF 合并', async () => {
    const m = await mergePdf([await mk('A'), await mk('B')])
    return '合并 ' + m.count + ' 页'
  })
  await T('split', 'PDF 拆分', async () => {
    const sp = await splitPdf(await mk('A'))
    return '拆出 ' + sp.length + ' 份'
  })
  await T('compress', 'PDF 压缩', async () => {
    const c = await compressPdf(await mk('A'))
    return '原 ' + c.inSize + 'B → ' + c.outSize + 'B'
  })
  await T('preview', 'pdf.js 预览加载', async () => {
    const { pdfjs, ensurePdfWorker, pdfWorkerSourceLabel } = await import('./pdfworker.js')
    const src = await ensurePdfWorker()
    const f = await mk('A')
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise
    return doc.numPages + ' 页（' + (pdfWorkerSourceLabel() || src) + '）'
  })

  return { module: 'PDF', items }
}
