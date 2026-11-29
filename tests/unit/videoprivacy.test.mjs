// 视频隐私清理核心逻辑单测（零依赖，Node 直接跑）。
// 守护：L1 元数据命令构造、L2 区域坐标/滤镜链、时间段 enable、像素化回退、插值。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sanitizeName, buildMetaArgs, buildMuteArgs, buildPitchArgs,
  regionBox, safeRadius, enableExpr, buildFilterChain, buildBlurArgs, interpolateTracks,
} from '../../src/lib/videoprivacy-core.js'

/* ---------------- L1 ---------------- */

test('buildMetaArgs：容器级 + 流级 metadata 全清，且 -c copy 无损', () => {
  const a = buildMetaArgs('in.mp4', 'out.mp4')
  assert.deepEqual(a.slice(0, 4), ['-i', 'in.mp4', '-map', '0'])
  assert.ok(a.includes('-map_metadata'), '必须清容器级 metadata')
  assert.ok(a.includes('-map_metadata:s:v'), '必须清视频流 metadata')
  assert.ok(a.includes('-map_metadata:s:a'), '必须清音频流 metadata')
  assert.ok(a.includes('copy'), '必须流拷贝零重编码')
  assert.equal(a[a.length - 1], 'out.mp4')
})

test('buildMetaArgs：streamTags=false 时不下发流级清理', () => {
  const a = buildMetaArgs('in.mp4', 'out.mp4', { streamTags: false })
  assert.ok(!a.includes('-map_metadata:s:v'))
})

test('buildMuteArgs：去音轨但视频流拷贝', () => {
  const a = buildMuteArgs('in.mp4', 'out.mp4')
  assert.ok(a.includes('-an'), '必须去音轨')
  assert.equal(a[a.indexOf('-c:v') + 1], 'copy', '视频流必须拷贝无损')
})

test('buildPitchArgs：变声滤镜 + 音轨重编码，视频流仍 copy', () => {
  const a = buildPitchArgs('in.mp4', 'out.mp4', { pitch: 0.9, rate: 48000 })
  const af = a[a.indexOf('-af') + 1]
  assert.match(af, /asetrate=48000\*0\.9/, '音高按 rate*pitch')
  assert.match(af, /aresample=48000/)
  assert.match(af, /atempo=1\.1111/, '补偿时长（1/0.9）')
  assert.equal(a[a.indexOf('-c:a') + 1], 'aac', '变声后音轨必须重编码')
  assert.equal(a[a.indexOf('-c:v') + 1], 'copy', '视频流仍无损')
})

test('buildPitchArgs：pitch 越界被 clamp', () => {
  const a = buildPitchArgs('in', 'out', { pitch: 99, rate: 999999 })
  const af = a[a.indexOf('-af') + 1]
  assert.ok(!af.includes('*99'), 'pitch 必须被钳制')
  assert.ok(!af.includes('999999'), '采样率必须被钳制')
})

/* ---------------- L2 ---------------- */

test('sanitizeName：去路径与特殊字符', () => {
  assert.equal(sanitizeName('my video (1).mp4'), 'my_video__1_.mp4')
})

test('regionBox：归一化坐标 → 偶数像素框，且不越界', () => {
  const b = regionBox({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 1280, 720)
  assert.equal(b.x, 128)
  assert.equal(b.y, 72)
  assert.ok(b.w % 2 === 0 && b.h % 2 === 0, '宽高必须为偶数')
  const edge = regionBox({ x: 0.9, y: 0.9, w: 0.9, h: 0.9 }, 1280, 720)
  assert.ok(edge.x + edge.w <= 1280, '框不得越过右边界')
  assert.ok(edge.y + edge.h <= 720, '框不得越过下边界')
})

test('safeRadius：不超过区域短边一半', () => {
  assert.equal(safeRadius(20, 200, 100), 5)
  assert.equal(safeRadius(999, 40, 20), 9, '超大强度被短边一半钳制（20/2-1=9）')
})

test('enableExpr：仅合法时间段产出，全片返回空', () => {
  assert.equal(enableExpr({ start: 12, end: 20 }), ":enable='between(t,12,20)'")
  assert.equal(enableExpr({ start: -1, end: -1 }), '')
  assert.equal(enableExpr({ start: 20, end: 12 }), '')
})

test('buildFilterChain：单区域模糊链结构完整', () => {
  const { graph, outLabel, regions } = buildFilterChain([
    { mode: 'blur', x: 0.1, y: 0.1, w: 0.3, h: 0.2, intensity: 20, start: 12, end: 20 },
  ], 1280, 720)
  assert.equal(regions, 1)
  assert.match(graph, /\[0:v\]split=2\[base\]\[src0\]/, '主输入一分为二')
  assert.match(graph, /crop=\d+:\d+:\d+:\d+,boxblur=/, '区域先裁剪再模糊')
  assert.match(graph, /overlay=\d+:\d+:enable='between\(t,12,20\)'/, '时间段 enable 生效')
  assert.equal(outLabel, 'm0')
})

test('buildFilterChain：黑框模式走 drawbox 不消耗 split', () => {
  const { graph, regions } = buildFilterChain([
    { mode: 'black', x: 0, y: 0, w: 0.2, h: 0.2, start: -1, end: -1 },
  ], 1280, 720)
  assert.equal(regions, 1)
  assert.match(graph, /\[0:v\]split=1\[base\]/, '无模糊区域时只分一路')
  assert.match(graph, /drawbox=.*color=black@1:t=fill/, '黑框 drawbox 正确')
  assert.ok(!graph.includes('overlay'), '纯黑框不需要 overlay')
})

test('buildFilterChain：像素化回退 boxblur（内核未编译 pixelize）', () => {
  const { graph } = buildFilterChain([
    { mode: 'pixelate', x: 0.1, y: 0.1, w: 0.4, h: 0.4, intensity: 20, start: -1, end: -1 },
  ], 1280, 720)
  assert.match(graph, /boxblur=/, '像素化回退到 boxblur')
  assert.ok(!graph.includes('pixelize'), '不得下发未编译的 pixelize')
})

test('buildFilterChain：多区域顺序链，label 递增不冲突', () => {
  const { graph, outLabel } = buildFilterChain([
    { mode: 'blur', x: 0, y: 0, w: 0.2, h: 0.2, intensity: 16, start: -1, end: -1 },
    { mode: 'black', x: 0.5, y: 0.5, w: 0.2, h: 0.2, start: 5, end: 9 },
  ], 1280, 720)
  assert.match(graph, /split=2\[base\]\[src0\]/, '只有 1 个模糊区需 split')
  assert.match(graph, /\[m0\].*drawbox.*\[m1\]/, '黑框接在上一区之后')
  assert.equal(outLabel, 'm1')
})

test('buildFilterChain：空区域返回空图', () => {
  const r = buildFilterChain([], 1280, 720)
  assert.equal(r.graph, '')
  assert.equal(r.outLabel, '0:v')
})

test('buildBlurArgs：完整编码命令（x264 + 音轨拷贝 + faststart）', () => {
  const a = buildBlurArgs('in.mp4', 'out.mp4', {
    regions: [{ mode: 'blur', x: 0.1, y: 0.1, w: 0.3, h: 0.3, intensity: 20, start: -1, end: -1 }],
    width: 1280, height: 720,
  })
  const af = a.indexOf('-filter_complex')
  assert.ok(af >= 0, '必须带 filter_complex')
  assert.equal(a[a.indexOf('-c:v') + 1], 'libx264')
  assert.equal(a[a.indexOf('-preset') + 1], 'ultrafast')
  assert.equal(a[a.indexOf('-c:a') + 1], 'copy')
  assert.ok(a.includes('+faststart'))
  assert.equal(a[a.length - 1], 'out.mp4')
})

test('buildBlurArgs：无区域返回 null（调用方避免空跑）', () => {
  assert.equal(buildBlurArgs('in', 'out', { regions: [] }), null)
})

/* ---------------- L3 插值（预留，P2 用） ---------------- */

test('interpolateTracks：两关键帧之间线性插值', () => {
  const out = interpolateTracks([
    { t: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
    { t: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.2 },
  ], 0.5)
  assert.equal(out.length, 3)
  assert.equal(out[1].x, 0.3, 't=0.5 处 x 应线性插值到中点')
  assert.ok(out.every((o) => !!o.id))
})
