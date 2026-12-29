// PDF 图片签名（纯模块：只依赖 pdf-lib，字节进字节出，Node 可直接单测）。
//
// 关键点：签名图在页面上的位置由用户在前端预览里拖出来，存的是「显示坐标」归一化矩形
// （左上角原点，0..1）。而 pdf-lib 的 drawImage 工作在页面原始坐标系（左下角原点，
// 未应用 /Rotate）。页面带 /Rotate 90/180/270 时，显示坐标与页面坐标系轴向不同，
// 这里用 mapDisplayRectToPdf 做四向映射，避免「签名画到页面外/角上」。
import { PDFDocument } from 'pdf-lib'

function toBytes(input) {
  if (input instanceof Uint8Array) return input
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  return new Uint8Array(input)
}

function normAngle(a) {
  let deg = Math.round(Number(a) || 0) % 360
  if (deg < 0) deg += 360
  // 合法值只有 0/90/180/270；其余按 0 处理
  return [0, 90, 180, 270].includes(deg) ? deg : 0
}

/**
 * 把显示坐标归一化矩形映射到页面坐标系（左下角原点，PDF 点）。
 * rect: { x, y, w, h }（显示页左上角为原点，0..1）
 * pageW/pageH: 页面原始宽高（page.getSize()）
 * rotation: 页面 /Rotate（0/90/180/270）
 * 返回 { x, y, width, height }
 */
export function mapDisplayRectToPdf(rect, pageW, pageH, rotation = 0) {
  const rot = normAngle(rotation)
  const swap = rot === 90 || rot === 270
  const dispW = swap ? pageH : pageW
  const dispH = swap ? pageW : pageH
  const X = (Number(rect.x) || 0) * dispW
  const Y = (Number(rect.y) || 0) * dispH
  const W = (Number(rect.w) || 0) * dispW
  const H = (Number(rect.h) || 0) * dispH
  if (rot === 90) {
    // 页面 (x,y) → 显示 (x_d = y, y_d = x)
    return { x: Y, y: X, width: H, height: W }
  }
  if (rot === 180) {
    // 页面 (x,y) → 显示 (x_d = pageW - x, y_d = y)
    return { x: pageW - X - W, y: Y, width: W, height: H }
  }
  if (rot === 270) {
    // 页面 (x,y) → 显示 (x_d = pageH - y, y_d = pageW - x)
    return { x: pageW - Y - H, y: pageH - X - W, width: H, height: W }
  }
  return { x: X, y: pageH - Y - H, width: W, height: H }
}

/**
 * 在指定页上叠加签名图。
 * pdfBytes: 原 PDF 字节
 * sigBytes: PNG（保留透明）或 JPEG 字节
 * opts: { kind: 'png'|'jpg', pageIndices: number[]（0 基）, rect: 归一化显示矩形, opacity: 0..1 }
 * 返回：新 PDF 字节（原文件不覆盖）
 */
export async function placeSignature(pdfBytes, sigBytes, { kind = 'png', pageIndices = [0], rect, opacity = 1 } = {}) {
  if (!rect || !(Number(rect.w) > 0) || !(Number(rect.h) > 0)) throw new Error('缺少签名位置')
  const src = toBytes(pdfBytes)
  const doc = await PDFDocument.load(src, { ignoreEncryption: true, updateMetadata: false })
  const pages = doc.getPages()
  if (!pages.length) throw new Error('PDF 没有页面')
  const indices = (Array.isArray(pageIndices) && pageIndices.length ? pageIndices : [pages.length - 1])
  for (const idx of indices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= pages.length) {
      const err = new Error('页码超出范围')
      err.code = 'pageOutOfRange'
      throw err
    }
  }
  const img = kind === 'jpg' ? await doc.embedJpg(toBytes(sigBytes)) : await doc.embedPng(toBytes(sigBytes))
  const alpha = Math.max(0.05, Math.min(1, Number(opacity) || 1))
  for (const idx of indices) {
    const page = pages[idx]
    const { width, height } = page.getSize()
    const mapped = mapDisplayRectToPdf(rect, width, height, page.getRotation().angle)
    page.drawImage(img, {
      x: mapped.x,
      y: mapped.y,
      width: mapped.width,
      height: mapped.height,
      opacity: alpha,
    })
  }
  const out = await doc.save({ useObjectStreams: true, updateMetadata: false })
  return out instanceof Uint8Array ? out : new Uint8Array(out)
}
