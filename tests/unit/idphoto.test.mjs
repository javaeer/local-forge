// M4/C2：证件照尺寸预设单测（毫米→像素、比例约分、预设完整性）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDPHOTO_PRESETS, IDPHOTO_DPI, mmToPx, idPhotoRatio, getIdPhotoPreset, idPhotoPixels } from '../../src/lib/idphoto.js'

test('证件照预设：6 档常用尺寸，像素与 300DPI 换算自洽', () => {
  assert.equal(IDPHOTO_PRESETS.length, 6)
  for (const p of IDPHOTO_PRESETS) {
    assert.ok(p.id && p.mm[0] > 0 && p.mm[1] > 0, '毫米尺寸必须为正')
    assert.ok(p.px[0] > 0 && p.px[1] > 0, '像素尺寸必须为正')
    // 像素与毫米@300DPI 的误差不超过 1px（US 2×2 英寸按 50.8mm 计算同样自洽）
    assert.ok(Math.abs(p.px[0] - mmToPx(p.mm[0], IDPHOTO_DPI)) <= 1, `${p.id} 宽像素不符：${p.px[0]} vs ${mmToPx(p.mm[0])}`)
    assert.ok(Math.abs(p.px[1] - mmToPx(p.mm[1], IDPHOTO_DPI)) <= 1, `${p.id} 高像素不符：${p.px[1]} vs ${mmToPx(p.mm[1])}`)
  }
})

test('证件照比例：毫米尺寸约分得到裁剪比例字符串', () => {
  assert.equal(idPhotoRatio('one'), '5:7')
  assert.equal(idPhotoRatio('one-big'), '11:16')
  assert.equal(idPhotoRatio('two-small'), '7:9')
  assert.equal(idPhotoRatio('two'), '5:7')
  assert.equal(idPhotoRatio('two-big'), '35:53')
  assert.equal(idPhotoRatio('us-visa'), '1:1')
})

test('证件照预设查询：未知 id 报错；像素返回副本', () => {
  assert.throws(() => getIdPhotoPreset('nope'), /未知证件照预设/)
  const px = idPhotoPixels('one')
  assert.deepEqual(px, [295, 413])
  px[0] = 1
  assert.deepEqual(idPhotoPixels('one'), [295, 413], '不得改到预设常量')
  assert.equal(mmToPx(25.4, 300), 300)
})
