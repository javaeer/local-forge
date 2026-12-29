// M4/B3：PDF 图片签名内核（纯 Node 可测部分）。
// 浏览器侧（预览拖放、图片解码）由 _e2e_pdf_m4.mjs 覆盖。
import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { mapDisplayRectToPdf, placeSignature } from '../../src/lib/pdfsign.js'

const PNG_1X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
))

test('mapDisplayRectToPdf：0° 时把显示矩形翻到左下原点坐标系', () => {
  const r = mapDisplayRectToPdf({ x: 0.5, y: 0.75, w: 0.2, h: 0.1 }, 300, 400, 0)
  assert.equal(r.x, 150)
  assert.equal(r.width, 60)
  assert.equal(r.height, 40)
  // 显示 y=0.75(300px) 高 40 → 距顶 300..340 → 距底 100..60
  assert.equal(r.y, 400 - 300 - 40)
})

test('mapDisplayRectToPdf：90/180/270 旋转四向映射轴向与页面边界自洽', () => {
  const pageW = 300, pageH = 400
  const rect = { x: 0.25, y: 0.5, w: 0.3, h: 0.2 }

  const r90 = mapDisplayRectToPdf(rect, pageW, pageH, 90)
  // 旋转 90 后显示宽=pageH、高=pageW，映射回页面后宽高互换
  assert.deepEqual(r90, { x: 0.5 * pageW, y: 0.25 * pageH, width: 0.2 * pageW, height: 0.3 * pageH })

  const r180 = mapDisplayRectToPdf(rect, pageW, pageH, 180)
  assert.deepEqual(r180, {
    x: pageW - 0.25 * pageW - 0.3 * pageW,
    y: 0.5 * pageH,
    width: 0.3 * pageW,
    height: 0.2 * pageH,
  })

  const r270 = mapDisplayRectToPdf(rect, pageW, pageH, 270)
  assert.deepEqual(r270, {
    x: pageW - 0.5 * pageW - 0.2 * pageW,
    y: pageH - 0.25 * pageH - 0.3 * pageH,
    width: 0.2 * pageW,
    height: 0.3 * pageH,
  })

  for (const r of [r90, r180, r270]) {
    assert.ok(r.x >= 0 && r.y >= 0, '应落在页面内')
    assert.ok(r.x + r.width <= pageW + 1e-9 && r.y + r.height <= pageH + 1e-9, '不应越界')
  }
})

test('mapDisplayRectToPdf：非法旋转角按 0° 处理', () => {
  const a = mapDisplayRectToPdf({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, 200, 300, 45)
  const b = mapDisplayRectToPdf({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, 200, 300, 0)
  assert.deepEqual(a, b)
})

async function makePdf(pages = 1, size = [300, 400]) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage(size)
  return doc.save({ useObjectStreams: false })
}

test('placeSignature：签在末页（默认）且页数/页面尺寸不变', async () => {
  const src = await makePdf(2)
  const out = await placeSignature(src, PNG_1X1, { kind: 'png', pageIndices: [1], rect: { x: 0.5, y: 0.7, w: 0.3, h: 0.1 } })
  assert.ok(out.length > 0)
  const doc = await PDFDocument.load(out)
  assert.equal(doc.getPageCount(), 2)
  assert.deepEqual(doc.getPage(1).getSize(), { width: 300, height: 400 })
  // 签名图必须作为 Image XObject 写进输出
  assert.ok(out.length > src.length, '嵌入签名后字节应增大')
  assert.ok(/\/Subtype\s*\/Image/.test(Buffer.from(out).toString('latin1')), '应写入图片 XObject')
})

test('placeSignature：越界页码抛 pageOutOfRange，缺位置抛错', async () => {
  const src = await makePdf(1)
  await assert.rejects(
    () => placeSignature(src, PNG_1X1, { kind: 'png', pageIndices: [2], rect: { x: 0, y: 0, w: 0.1, h: 0.1 } }),
    (e) => e.code === 'pageOutOfRange',
  )
  await assert.rejects(
    () => placeSignature(src, PNG_1X1, { kind: 'png', pageIndices: [0], rect: { x: 0, y: 0, w: 0, h: 0 } }),
    /缺少签名位置/,
  )
})
