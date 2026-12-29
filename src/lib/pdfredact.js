// PDF 永久涂黑（Redact）：纯函数部分（Node 可测）+ 浏览器渲染重建。
//
// 关键语义（施工图 §5 B4）：被标注的页面整页光栅化为图片再填黑，因此该页文字层、矢量与表单
// 会永久消失（不可复制/搜索）；未标注的页面原样拷贝保留原文字层。原文件不覆盖，产物为 -redacted.pdf。
import { PDFDocument } from 'pdf-lib'

/** 归一化矩形裁剪到 [0,1]；面积为 0 或非法返回 null */
export function clampRect(r) {
  if (!r) return null
  let x = Math.min(1, Math.max(0, Number(r.x) || 0))
  let y = Math.min(1, Math.max(0, Number(r.y) || 0))
  let w = Number(r.w) || 0
  let h = Number(r.h) || 0
  if (w < 0) { x += w; w = -w }
  if (h < 0) { y += h; h = -h }
  if (x + w > 1) w = 1 - x
  if (y + h > 1) h = 1 - y
  if (w <= 0 || h <= 0) return null
  return { x, y, w, h }
}

/** 在 2D context 上按归一化矩形填充黑色（纯函数：只调用 ctx.fillRect，便于 mock 单测） */
export function paintRedactions(ctx, rects, width, height, color = 'rgb(0,0,0)') {
  if (!ctx || !Array.isArray(rects) || !rects.length) return 0
  let painted = 0
  ctx.save()
  ctx.fillStyle = color
  for (const raw of rects) {
    const r = clampRect(raw)
    if (!r) continue
    const px = Math.floor(r.x * width)
    const py = Math.floor(r.y * height)
    const pw = Math.max(1, Math.round(r.w * width))
    const ph = Math.max(1, Math.round(r.h * height))
    ctx.fillRect(px, py, pw, ph)
    painted++
  }
  ctx.restore()
  return painted
}

/**
 * 生成涂黑后的 PDF。
 * file: PDF File（浏览器）
 * opts: { marks: { [pageIndex:number]: [{x,y,w,h}] }, scale = 2, quality = 0.92, onprogress }
 * 返回 { bytes, pages, redactedPages }
 */
export async function redactPdf(file, { marks = {}, scale = 2, quality = 0.92, onprogress } = {}) {
  const totalMarks = Object.values(marks || {}).reduce((n, list) => n + (Array.isArray(list) ? list.filter((r) => clampRect(r)).length : 0), 0)
  if (!totalMarks) {
    const err = new Error('请先在预览页上画出至少一个黑框')
    err.code = 'redactNoMarks'
    throw err
  }
  const srcBytes = new Uint8Array(await file.arrayBuffer())
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true, updateMetadata: false })
  const pageCount = srcDoc.getPageCount()
  const { pdfjs, ensurePdfWorker } = await import('./pdfworker.js')
  await ensurePdfWorker()
  const pdfDoc = await pdfjs.getDocument({ data: srcBytes.slice(), isEvalSupported: false }).promise
  const out = await PDFDocument.create()
  let redactedPages = 0
  const s = Math.max(1, Number(scale) || 2)

  for (let i = 0; i < pageCount; i++) {
    const rects = Array.isArray(marks[i]) ? marks[i].filter((r) => clampRect(r)) : []
    if (!rects.length) {
      const [copied] = await out.copyPages(srcDoc, [i])
      out.addPage(copied)
    } else {
      const page = await pdfDoc.getPage(i + 1)
      const viewport = page.getViewport({ scale: s })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'rgb(255,255,255)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport }).promise
      paintRedactions(ctx, rects, canvas.width, canvas.height)
      const blob = await new Promise((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error('第 ' + (i + 1) + ' 页渲染失败'))), 'image/jpeg', quality),
      )
      const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()))
      const vp1 = page.getViewport({ scale: 1 })
      const newPage = out.addPage([vp1.width, vp1.height])
      newPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height })
      redactedPages++
    }
    if (onprogress) onprogress(Math.round(((i + 1) / pageCount) * 100))
  }
  const saved = await out.save({ useObjectStreams: true, updateMetadata: false })
  return {
    bytes: saved instanceof Uint8Array ? saved : new Uint8Array(saved),
    pages: pageCount,
    redactedPages,
  }
}
