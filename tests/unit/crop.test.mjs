// 批量裁剪内核单测：纯函数、零 DOM 依赖，node --test 直接跑。
// 覆盖：比例解析、最大内接窗口、九宫格锚点、safeArea、禁止放大、
//       显著性定位、cropImageData 尺寸/像素、可复现、文件名 slug。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseRatio, anchorPoint, computeCropRect, detectSalientRegion,
  cropImageData, planCrop, ratioSlug,
} from '../../src/lib/crop.js'

const img = (w, h, fill = (x, y) => [x, y, (x + y) & 255, 255]) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fill(x, y)
      const i = (y * w + x) * 4
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
    }
  }
  return { data, width: w, height: h }
}

test('parseRatio：合法比例串与数字', () => {
  assert.deepEqual(parseRatio('1:1'), { w: 1, h: 1 })
  assert.deepEqual(parseRatio('16:9'), { w: 16, h: 9 })
  assert.deepEqual(parseRatio('9:16'), { w: 9, h: 16 })
  assert.deepEqual(parseRatio(2), { w: 2, h: 1 })
  assert.deepEqual(parseRatio('4:3'), { w: 4, h: 3 })
})

test('parseRatio：非法输入回退 1:1 并记 issue', () => {
  const issues = []
  assert.deepEqual(parseRatio('abc', issues), { w: 1, h: 1 })
  assert.deepEqual(parseRatio('1:0', issues), { w: 1, h: 1 })
  assert.ok(issues.some((i) => i.code === 'ratio-invalid'))
})

test('anchorPoint：九宫格中心点', () => {
  assert.deepEqual(anchorPoint('top-left'), { x: 1 / 6, y: 1 / 6 })
  assert.deepEqual(anchorPoint('bottom-right'), { x: 5 / 6, y: 5 / 6 })
  assert.deepEqual(anchorPoint('center'), { x: 1 / 2, y: 1 / 2 })
  assert.deepEqual(anchorPoint('middle-center'), { x: 1 / 2, y: 1 / 2 })
})

test('computeCropRect：1:1 在宽图上取最大正方形，不越界', () => {
  const p = computeCropRect({ width: 400, height: 200 }, { ratio: '1:1', location: 'anchor', anchor: 'center' })
  assert.equal(p.rect.w, 200)
  assert.equal(p.rect.h, 200)
  assert.ok(p.rect.x >= 0 && p.rect.y >= 0)
  assert.ok(p.rect.x + p.rect.w <= 400)
  assert.ok(p.rect.y + p.rect.h <= 200)
})

test('computeCropRect：[A] 同源比例默认框留边距，不满图', () => {
  // 2:3 源图 + 2:3 目标：最大内接窗口本会占满整图导致看不见/拖不动框，
  // 修正后默认框应约 90%（四周留白），且仍精确 2:3 并居中。
  const p = computeCropRect({ width: 600, height: 900 }, { ratio: '2:3', location: 'anchor', anchor: 'center' })
  assert.ok(p.rect.w < 600 * 0.95 && p.rect.h < 900 * 0.95, '默认框不应占满整图')
  assert.ok(p.rect.w >= 600 * 0.85 && p.rect.h >= 900 * 0.85, '默认框应约 90%')
  assert.ok(Math.abs(p.rect.w / p.rect.h - 2 / 3) < 0.02, '比例仍应精确 2:3')
  // 居中
  assert.ok(Math.abs(p.rect.x - (600 - p.rect.w) / 2) <= 1)
  assert.ok(Math.abs(p.rect.y - (900 - p.rect.h) / 2) <= 1)
})

test('computeCropRect：[A] manual 框不受同源边距修正影响', () => {
  const p = computeCropRect({ width: 600, height: 900 }, {
    ratio: '2:3', location: 'manual', rect: { x: 0, y: 0, w: 0.5, h: 0.5 },
  })
  // 手动框归一化 0.5*600=300 宽，按 2:3 内接 → 300x450，占源图 50%
  assert.ok(Math.abs(p.rect.w - 300) <= 1, `manual 框宽应约 300，实际 ${p.rect.w}`)
  assert.ok(Math.abs(p.rect.h - 450) <= 1, `manual 框高应约 450，实际 ${p.rect.h}`)
})

test('computeCropRect：[A] inset=0 可关闭边距修正', () => {
  const p = computeCropRect({ width: 600, height: 900 }, { ratio: '2:3', location: 'anchor', anchor: 'center', inset: 0 })
  assert.equal(p.rect.w, 600)
  assert.equal(p.rect.h, 900)
})

test('computeCropRect：9:16 在横图上取竖条，比例精确', () => {
  const p = computeCropRect({ width: 400, height: 300 }, { ratio: '9:16', location: 'anchor', anchor: 'center' })
  assert.ok(p.rect.w < p.rect.h, '竖图窗口应是竖条')
  assert.ok(Math.abs(p.rect.w / p.rect.h - 9 / 16) < 0.02, '比例应接近 9:16')
  assert.ok(p.rect.x + p.rect.w <= 400 && p.rect.y + p.rect.h <= 300)
})

test('computeCropRect：锚点定位——top-left 窗口靠左，bottom-right 靠右', () => {
  // 最大内接窗口必有一个维度贴满源图（这里是 y），只验证可移动的 x 维度
  const src = { width: 400, height: 200 }
  const tl = computeCropRect(src, { ratio: '1:1', location: 'anchor', anchor: 'top-left' })
  const br = computeCropRect(src, { ratio: '1:1', location: 'anchor', anchor: 'bottom-right' })
  assert.ok(tl.rect.x < br.rect.x, '左上锚点 x 应更小')
  assert.equal(tl.rect.x, 0, '左上锚点窗口贴左边界')
  assert.equal(br.rect.x + br.rect.w, 400, '右下锚点窗口贴右边界')
  assert.equal(tl.rect.y, br.rect.y, 'y 维度窗口已占满，两者相同')
})

test('computeCropRect：禁止放大——target 超窗口时回退并记 issue', () => {
  const p = computeCropRect({ width: 100, height: 100 }, {
    ratio: '1:1', location: 'anchor', anchor: 'center', targetW: 1000, targetH: 1000,
  })
  assert.ok(p.target.w <= p.rect.w && p.target.h <= p.rect.h, '目标不得大于窗口')
  assert.ok(p.issues.some((i) => i.code === 'upscale-suppressed'))
})

test('computeCropRect：safeArea 越界标记', () => {
  const p = computeCropRect({ width: 100, height: 100 }, {
    ratio: '1:1', location: 'smart',
    subject: { x: 0, y: 0, w: 0.15, h: 0.15, score: 1 },
    safeArea: 0.5,
  })
  assert.ok(p.issues.some((i) => i.code === 'subject-out-of-bounds'))
})

test('computeCropRect：smart 无主体时降级 anchor 并记 issue', () => {
  const p = computeCropRect({ width: 100, height: 100 }, { ratio: '1:1', location: 'smart' })
  assert.equal(p.location, 'anchor')
  assert.ok(p.issues.some((i) => i.code === 'no-subject'))
})

test('detectSalientRegion：能定位到浅色背景上的深色主体块', () => {
  const w = 120, h = 120
  const src = img(w, h, (x, y) => {
    const inBlock = x >= 40 && x < 80 && y >= 40 && y < 80
    const v = inBlock ? 20 : 240
    return [v, v, v, 255]
  })
  const s = detectSalientRegion(src, { ratio: '1:1' })
  // 主体块中心约在 (60,60) → 归一化 0.5 附近
  const cx = s.x + s.w / 2, cy = s.y + s.h / 2
  assert.ok(Math.abs(cx - 0.5) < 0.15, `检测中心 x 应接近 0.5，实际 ${cx}`)
  assert.ok(Math.abs(cy - 0.5) < 0.15, `检测中心 y 应接近 0.5，实际 ${cy}`)
})

test('planCrop：[BUGFIX] 非 1:1 比例不再被二次解析回退为 1:1', () => {
  // 曾存在严重 bug：planCrop 把 parseRatio 的对象结果传给 computeCropRect，
  // 后者期望字符串 → 判非法回退 1:1，导致所有 2:3/9:16 等比例实际都按 1:1 裁剪。
  const src = img(300, 450)
  for (const [ratio, expW, expH] of [['2:3', 270, 405], ['9:16', 253, 450], ['16:9', 300, 169]]) {
    const p = planCrop(src, { ratio, location: 'anchor', anchor: 'center' })
    assert.ok(!p.issues.some((i) => i.code === 'ratio-invalid'), `${ratio} 不应产生 ratio-invalid`)
    assert.ok(Math.abs(p.rect.w / p.rect.h - expW / expH) < 0.03,
      `${ratio} 比例应精确，实际 ${p.rect.w}x${p.rect.h}`)
  }
  // target 也应跟随 2:3（A 留边后约 270x405），绝非 300x300 正方形
  const p = planCrop(src, { ratio: '2:3', location: 'anchor', anchor: 'center' })
  assert.ok(p.target.h > p.target.w * 1.4, `2:3 target 应为竖框，实际 ${p.target.w}x${p.target.h}`)
})

test('planCrop：subjectHints 优先于内置检测（Pro 接缝）', () => {
  const src = img(200, 200)
  const p = planCrop(src, {
    ratio: '1:1', location: 'smart',
    subjectHints: [{ x: 0, y: 0, w: 0.5, h: 0.5, score: 0.9 }],
  })
  assert.deepEqual(p.subject, { x: 0, y: 0, w: 0.5, h: 0.5, score: 0.9 })
})

test('cropImageData：输出尺寸精确、不透明、尺寸与 target 一致', () => {
  const src = img(100, 100)
  const out = cropImageData(src, { x: 0, y: 0, w: 50, h: 50 }, { w: 64, h: 64 })
  assert.equal(out.width, 64)
  assert.equal(out.height, 64)
  assert.equal(out.data.length, 64 * 64 * 4)
  assert.equal(out.data[3], 255, '输出应不透明')
})

test('cropImageData：透明像素合成到白底', () => {
  const src = img(10, 10, () => [200, 100, 50, 0])
  const out = cropImageData(src, { x: 0, y: 0, w: 10, h: 10 }, { w: 10, h: 10 })
  assert.equal(out.data[0], 255)
  assert.equal(out.data[1], 255)
  assert.equal(out.data[2], 255)
  assert.equal(out.data[3], 255)
})

test('cropImageData：裁剪区域正确——取右半边应得到该区域的像素', () => {
  const src = img(20, 10, (x) => [x * 10, 0, 0, 255])
  const out = cropImageData(src, { x: 10, y: 0, w: 10, h: 10 }, { w: 10, h: 10 })
  // 右半边第一个像素 x=10 → R=100
  assert.ok(out.data[0] >= 100 && out.data[0] <= 110, `R 应约 100，实际 ${out.data[0]}`)
})

test('可复现：同输入同输出', () => {
  const src = img(80, 60)
  const opts = { ratio: '4:3', location: 'anchor', anchor: 'center', targetW: 640, targetH: 480 }
  const a = computeCropRect(src, opts)
  const b = computeCropRect(src, opts)
  assert.deepEqual(a, b)
})

test('ratioSlug：稳定文件名片段', () => {
  assert.equal(ratioSlug('1:1'), '1x1')
  assert.equal(ratioSlug('9:16'), '9x16')
  assert.equal(ratioSlug('4:3'), '4x3')
})
