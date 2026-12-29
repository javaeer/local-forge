// M1 接线护栏：B1/B2/C1 三个能力注册进 batch.js 的 OPS，供批处理 / 任务中心 / Pro 配方共用。
// 浏览器侧（canvas 解码、qpdf wasm）在 e2e 覆盖；此处验证注册契约与纯 Node 可跑的分支。
import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { OPS, PRESETS } from '../../src/lib/batch.js'

const PNG = new Uint8Array(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
))

test('pdf-clean：注册契约齐全', () => {
  const op = OPS['pdf-clean']
  assert.ok(op, 'pdf-clean 应已注册')
  assert.equal(op.id, 'pdf-clean')
  assert.equal(op.accept, 'application/pdf')
  assert.equal(typeof op.run, 'function')
  assert.deepEqual(op.defaults, {})
  assert.equal(op.match({ name: 'a.pdf' }), true)
  assert.equal(op.match({ name: 'a.PDF' }), true)
  assert.equal(op.match({ name: 'a.png' }), false)
})

test('pdf-clean：清掉 Info 元数据并返回真实 Blob', async () => {
  const doc = await PDFDocument.create()
  doc.addPage()
  doc.setTitle('secret-title')
  doc.setAuthor('alice')
  const bytes = await doc.save()
  const file = new File([bytes], 'report.pdf', { type: 'application/pdf' })
  const out = await OPS['pdf-clean'].run(file, {})
  assert.ok(out.blob instanceof Blob, '必须返回 Blob')
  assert.ok(out.blob.size > 0)
  assert.equal(out.name, 'report-clean.pdf')
  const buf = Buffer.from(new Uint8Array(await out.blob.arrayBuffer()))
  assert.ok(!buf.toString('latin1').includes('secret-title'), 'Info 标题应被清掉')
})

test('pdf-encrypt：注册契约 + 缺密码时的明确错误', async () => {
  const op = OPS['pdf-encrypt']
  assert.ok(op, 'pdf-encrypt 应已注册')
  assert.equal(op.id, 'pdf-encrypt')
  assert.equal(op.accept, 'application/pdf')
  assert.equal(op.defaults.allowPrint, true)
  assert.equal(op.defaults.allowModify, false)
  assert.equal(op.defaults.allowExtract, true)
  assert.equal(op.match({ name: 'doc.pdf' }), true)
  const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'doc.pdf', { type: 'application/pdf' })
  await assert.rejects(
    () => op.run(file, { user: '', owner: '', allowPrint: true, allowModify: false, allowExtract: true }),
    (e) => e.code === 'pdfEncryptNeedPwd',
  )
})

test('image-compress-target：注册契约 + match + 无效目标大小报错', async () => {
  const op = OPS['image-compress-target']
  assert.ok(op, 'image-compress-target 应已注册')
  assert.equal(op.id, 'image-compress-target')
  assert.equal(op.accept, 'image/*')
  assert.equal(op.defaults.targetKB, 200)
  assert.equal(op.defaults.allowResize, false)
  assert.equal(op.defaults.outMime, 'image/jpeg')
  assert.equal(op.match({ name: 'a.jpg' }), true)
  assert.equal(op.match({ name: 'a.webp' }), true)
  assert.equal(op.match({ name: 'a.pdf' }), false)
  const file = new File([PNG], 'a.png', { type: 'image/png' })
  await assert.rejects(() => op.run(file, { targetKB: 0, allowResize: false, outMime: 'image/jpeg' }), /目标大小无效/)
  await assert.rejects(() => op.run(file, { targetKB: 999999, allowResize: false, outMime: 'image/jpeg' }), /目标大小无效/)
})

test('预设：包含图片压到 200KB', () => {
  const p = PRESETS.find((x) => x.id === 'image-200kb')
  assert.ok(p, '应新增 image-200kb 预设')
  assert.equal(p.op, 'image-compress-target')
  assert.equal(p.params.targetKB, 200)
})
