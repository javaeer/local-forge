// 拼版打印内核（A4 8 格 / 4×6 英寸 6 格）：纯函数 + pdf-lib，Node 可直接单测。
//
// 设计取舍：
//  - 网格几何（页边距 / 格间距 / 格子矩形）与图片 fit 计算全部是纯函数，便于单测与预览复用；
//  - 拼版只用 pdf-lib 嵌入图片（PNG/JPEG），其它格式由调用方先转成 JPEG；
//  - 图片「等比缩放居中」放入格子（contain），不裁切、不拉伸，留白由相纸裁切解决。
import { PDFDocument, rgb } from 'pdf-lib'

const MM = 72 / 25.4

export const IMPOSE_PRESETS = [
  { id: 'a4-8', pageMm: [210, 297], cols: 2, rows: 4, defaultMarginMm: 6, defaultGapMm: 4 },
  { id: '4x6-6', pageMm: [101.6, 152.4], cols: 2, rows: 3, defaultMarginMm: 2, defaultGapMm: 1 },
]

export function mmToPt(mm) {
  return Number(mm) * MM
}

export function getImposePreset(id) {
  const p = IMPOSE_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error('未知拼版预设：' + id)
  return p
}

/**
 * 计算网格与每个格子的页面坐标（左下角原点，单位 pt）。
 * opts: { marginMm, gapMm }（缺省用预设默认值）
 * 返回 { pageW, pageH, cellW, cellH, margin, gap, cols, rows, cells: [{x,y,w,h}] }
 */
export function gridCells(presetId, { marginMm, gapMm } = {}) {
  const p = getImposePreset(presetId)
  const margin = mmToPt(marginMm != null ? marginMm : p.defaultMarginMm)
  const gap = mmToPt(gapMm != null ? gapMm : p.defaultGapMm)
  const pageW = mmToPt(p.pageMm[0])
  const pageH = mmToPt(p.pageMm[1])
  const cellW = (pageW - margin * 2 - gap * (p.cols - 1)) / p.cols
  const cellH = (pageH - margin * 2 - gap * (p.rows - 1)) / p.rows
  if (!(cellW > 0) || !(cellH > 0)) throw new Error('页边距或格间距过大，没有可用格子空间')
  const cells = []
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < p.cols; c++) {
      const x = margin + c * (cellW + gap)
      const yTop = pageH - margin - r * (cellH + gap)
      cells.push({ x, y: yTop - cellH, w: cellW, h: cellH })
    }
  }
  return { pageW, pageH, cellW, cellH, margin, gap, cols: p.cols, rows: p.rows, cells }
}

/** 等比 contain 适配：在 boxW×boxH 内求最大等比矩形并居中（相对格子左上角偏移） */
export function fitContain(imgW, imgH, boxW, boxH) {
  const w0 = Math.max(1e-6, Number(imgW) || 0)
  const h0 = Math.max(1e-6, Number(imgH) || 0)
  const s = Math.min(boxW / w0, boxH / h0)
  const width = w0 * s
  const height = h0 * s
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height }
}

/**
 * 把图片按网格排进 PDF。
 * items: [{ bytes: Uint8Array, kind: 'png'|'jpg', width?, height? }]（按数组顺序填格）
 * opts: { preset, marginMm, gapMm, cutLines, onprogress }
 * 返回 { bytes, pages, count, perPage, pageW, pageH }
 */
export async function imposeImages(items, { preset = 'a4-8', marginMm, gapMm, cutLines = true, onprogress } = {}) {
  if (!items || !items.length) throw new Error('未选择图片')
  const grid = gridCells(preset, { marginMm, gapMm })
  const perPage = grid.cells.length
  const out = await PDFDocument.create()
  let page = null
  let slot = 0
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    const kind = it.kind === 'jpg' ? 'jpg' : 'png'
    const img = kind === 'jpg' ? await out.embedJpg(it.bytes) : await out.embedPng(it.bytes)
    if (!page || slot >= perPage) {
      page = out.addPage([grid.pageW, grid.pageH])
      if (cutLines) {
        for (const c of grid.cells) {
          page.drawRectangle({
            x: c.x, y: c.y, width: c.w, height: c.h,
            borderWidth: 0.4, borderColor: rgb(0.72, 0.72, 0.72),
          })
        }
      }
      slot = 0
    }
    const cell = grid.cells[slot++]
    const pad = Math.min(cell.w, cell.h) * 0.04
    const fit = fitContain(img.width, img.height, cell.w - pad * 2, cell.h - pad * 2)
    page.drawImage(img, {
      x: cell.x + pad + fit.x,
      y: cell.y + pad + fit.y,
      width: fit.width,
      height: fit.height,
    })
    if (onprogress) onprogress(Math.round(((i + 1) / items.length) * 100))
  }
  const saved = await out.save({ useObjectStreams: true })
  const bytes = saved instanceof Uint8Array ? saved : new Uint8Array(saved)
  return { bytes, pages: Math.ceil(items.length / perPage), count: items.length, perPage, pageW: grid.pageW, pageH: grid.pageH }
}
