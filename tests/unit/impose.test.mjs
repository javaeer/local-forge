// M4/C3：拼版打印内核单测（网格几何 / contain 适配 / pdf-lib 页数与页面尺寸）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { IMPOSE_PRESETS, getImposePreset, gridCells, fitContain, imposeImages, mmToPt } from '../../src/lib/impose.js'

const PNG_1X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
))

test('拼版预设：A4 8 格与 4×6 6 格，格数正确', () => {
  assert.deepEqual(IMPOSE_PRESETS.map((p) => p.id), ['a4-8', '4x6-6'])
  const a4 = gridCells('a4-8')
  assert.equal(a4.cells.length, 8)
  assert.equal(a4.cols, 2)
  assert.equal(a4.rows, 4)
  assert.ok(Math.abs(a4.pageW - 595.28) < 0.5, 'A4 宽应约 595.28pt')
  assert.ok(Math.abs(a4.pageH - 841.89) < 0.5, 'A4 高应约 841.89pt')

  const p46 = gridCells('4x6-6')
  assert.equal(p46.cells.length, 6)
  assert.equal(p46.cols, 2)
  assert.equal(p46.rows, 3)
  assert.ok(Math.abs(p46.pageW - mmToPt(101.6)) < 1e-6)
  assert.ok(Math.abs(p46.pageH - mmToPt(152.4)) < 1e-6)
})

test('网格几何：格子全部落在页面内、互不重叠、尺寸一致', () => {
  for (const p of IMPOSE_PRESETS) {
    const g = gridCells(p.id)
    const eps = 1e-6
    for (const c of g.cells) {
      assert.ok(c.x >= g.margin - eps && c.y >= g.margin - eps, `${p.id} 格子越出页边距`)
      assert.ok(c.x + c.w <= g.pageW - g.margin + eps, `${p.id} 格子越右边界`)
      assert.ok(c.y + c.h <= g.pageH - g.margin + eps, `${p.id} 格子越上边界`)
      assert.ok(Math.abs(c.w - g.cellW) < eps && Math.abs(c.h - g.cellH) < eps, '格子尺寸应一致')
    }
    for (let i = 0; i < g.cells.length; i++) {
      for (let j = i + 1; j < g.cells.length; j++) {
        const a = g.cells[i], b = g.cells[j]
        const overlapX = a.x < b.x + b.w - eps && b.x < a.x + a.w - eps
        const overlapY = a.y < b.y + b.h - eps && b.y < a.y + a.h - eps
        assert.ok(!(overlapX && overlapY), `${p.id} 格子 ${i} 与 ${j} 重叠`)
      }
    }
  }
})

test('网格几何：页边距/间距过大时明确报错', () => {
  assert.throws(() => gridCells('4x6-6', { marginMm: 90 }), /没有可用格子空间/)
  assert.throws(() => gridCells('nope'), /未知拼版预设/)
})

test('fitContain：保持比例、居中、不超出格子', () => {
  const wide = fitContain(400, 100, 100, 100)
  assert.equal(wide.width, 100)
  assert.equal(wide.height, 25)
  assert.equal(wide.x, 0)
  assert.equal(wide.y, 37.5)

  const tall = fitContain(100, 400, 200, 100)
  assert.equal(tall.height, 100)
  assert.equal(tall.width, 25)
  assert.equal(tall.x, 87.5)
  assert.equal(tall.y, 0)

  const sq = fitContain(300, 300, 150, 100)
  assert.equal(sq.width, 100)
  assert.equal(sq.height, 100)
  assert.equal(sq.x, 25)
  assert.equal(sq.y, 0)
})

test('imposeImages：9 张图在 A4 8 格下排成 2 页，页面尺寸为 A4', async () => {
  const items = Array.from({ length: 9 }, () => ({ bytes: PNG_1X1, kind: 'png' }))
  const res = await imposeImages(items, { preset: 'a4-8' })
  assert.equal(res.count, 9)
  assert.equal(res.perPage, 8)
  assert.equal(res.pages, 2)
  const doc = await PDFDocument.load(res.bytes)
  assert.equal(doc.getPageCount(), 2)
  const { width, height } = doc.getPage(0).getSize()
  assert.ok(Math.abs(width - 595.28) < 0.5 && Math.abs(height - 841.89) < 0.5)
})

test('imposeImages：6 张图在 4×6 6 格下正好 1 页；裁切线关闭同样可生成', async () => {
  const items = Array.from({ length: 6 }, () => ({ bytes: PNG_1X1, kind: 'png' }))
  const withLines = await imposeImages(items, { preset: '4x6-6', cutLines: true })
  assert.equal(withLines.pages, 1)
  const doc = await PDFDocument.load(withLines.bytes)
  assert.equal(doc.getPageCount(), 1)
  const noLines = await imposeImages(items, { preset: '4x6-6', cutLines: false })
  assert.equal(noLines.pages, 1)
  const doc2 = await PDFDocument.load(noLines.bytes)
  assert.equal(doc2.getPageCount(), 1)
  await assert.rejects(() => imposeImages([], {}), /未选择图片/)
})
