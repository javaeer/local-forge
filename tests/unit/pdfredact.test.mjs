// M4/B4：PDF 永久涂黑内核单测（矩形裁剪 + 填黑调用；浏览器光栅重建由 _e2e_pdf_m4.mjs 覆盖）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { clampRect, paintRedactions } from '../../src/lib/pdfredact.js'

test('clampRect：越界矩形裁到页面内，零面积/非法返回 null', () => {
  assert.deepEqual(clampRect({ x: 0.2, y: 0.3, w: 0.4, h: 0.5 }), { x: 0.2, y: 0.3, w: 0.4, h: 0.5 })
  const clipped = clampRect({ x: 0.8, y: 0.9, w: 0.5, h: 0.5 })
  assert.ok(Math.abs(clipped.w - 0.2) < 1e-9 && Math.abs(clipped.h - 0.1) < 1e-9)
  assert.equal(clampRect({ x: 0.1, y: 0.1, w: 0, h: 0.3 }), null)
  assert.equal(clampRect({ x: 1.2, y: 0.1, w: 0.2, h: 0.2 }), null)
  assert.equal(clampRect(null), null)
  // 负宽高自动翻正
  const flipped = clampRect({ x: 0.6, y: 0.6, w: -0.2, h: -0.1 })
  assert.ok(Math.abs(flipped.x - 0.4) < 1e-9 && Math.abs(flipped.y - 0.5) < 1e-9, JSON.stringify(flipped))
  assert.ok(Math.abs(flipped.w - 0.2) < 1e-9 && Math.abs(flipped.h - 0.1) < 1e-9)
})

test('paintRedactions：按归一化矩形换算像素并填黑（mock ctx）', () => {
  const calls = []
  const fills = []
  const ctx = {
    fillStyle: '',
    save() { this.saved = true },
    restore() { this.restored = true },
    fillRect(x, y, w, h) { calls.push([x, y, w, h]) },
  }
  const n = paintRedactions(ctx, [
    { x: 0.5, y: 0.25, w: 0.25, h: 0.5 },
    { x: 0.1, y: 0.1, w: 0, h: 0.5 },
  ], 200, 400)
  assert.equal(n, 1, '零面积矩形应被跳过')
  assert.equal(ctx.fillStyle, 'rgb(0,0,0)')
  assert.equal(ctx.saved, true)
  assert.equal(ctx.restored, true)
  assert.deepEqual(calls, [[100, 100, 50, 200]])
  // 空输入不调用
  const ctx2 = { save() {}, restore() {}, fillRect() { fills.push(1) } }
  assert.equal(paintRedactions(ctx2, [], 100, 100), 0)
  assert.equal(fills.length, 0)
})
