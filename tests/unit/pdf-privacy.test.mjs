// B1：PDF 清元数据（Info 全键 + XMP）—— Node 侧纯函数测试，零 DOM。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { cleanPdfMeta, summarizePdfMeta } from '../../src/lib/pdfprivacy.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

async function makeFixture() {
  const doc = await PDFDocument.create()
  doc.addPage([300, 400])
  doc.addPage([300, 400])
  doc.setTitle('机密标题')
  doc.setAuthor('张三')
  doc.setSubject('机密项目')
  doc.setKeywords(['内部', '绝密'])
  doc.setCreator('SecretCo')
  const info = doc.context.lookup(doc.context.trailerInfo.Info)
  info.set(PDFName.of('Company'), PDFString.of('Acme'))
  const xmp = '<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><MARKER-XMP>CONFIDENTIAL</MARKER-XMP></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
  const ref = doc.context.register(doc.context.stream(new TextEncoder().encode(xmp)))
  doc.catalog.set(PDFName.of('Metadata'), ref)
  return doc.save({ useObjectStreams: false })
}

// UTF-16BE（带 BOM）字节串：pdf-lib 写中文 PDFString 的编码方式
function utf16beHex(str) {
  let out = 'FEFF'
  for (const ch of str) out += ch.codePointAt(0).toString(16).padStart(4, '0').toUpperCase()
  return out
}

test('清元数据：Info 全键（含自定义项）与 XMP 全部消失', async () => {
  const before = await makeFixture()
  const bSum = await summarizePdfMeta(before)
  assert.equal(bSum.author, '张三')
  assert.equal(bSum.hasXmp, true)
  assert.deepEqual(bSum.custom.map((c) => c.key), ['Company'])

  const out = await cleanPdfMeta(before)
  const raw = Buffer.from(out).toString('latin1')
  for (const marker of ['Acme', 'SecretCo', 'MARKER-XMP', 'CONFIDENTIAL', 'xpacket', '/Metadata', '/Info']) {
    assert.ok(!raw.includes(marker), `残留 ${marker}`)
  }
  // 中文以 UTF-16BE 写入，按编码后的十六进制片段检查
  for (const zh of ['张三', '机密标题', '机密项目']) {
    assert.ok(!raw.includes(utf16beHex(zh)), `残留中文元数据：${zh}`)
  }

  const aSum = await summarizePdfMeta(out)
  assert.equal(aSum.title, '')
  assert.equal(aSum.author, '')
  assert.equal(aSum.subject, '')
  assert.equal(aSum.keywords, '')
  assert.equal(aSum.creator, '')
  assert.equal(aSum.producer, '')
  assert.equal(aSum.custom.length, 0)
  assert.equal(aSum.hasXmp, false)
  assert.equal(aSum.pages, 2, '页数必须与原件一致')
})

test('清元数据幂等：二次清理不报错、体积不膨胀', async () => {
  const once = await cleanPdfMeta(await makeFixture())
  const twice = await cleanPdfMeta(once)
  const a = await summarizePdfMeta(twice)
  assert.equal(a.title, '')
  assert.equal(a.hasXmp, false)
  assert.ok(Math.abs(twice.length - once.length) <= once.length * 0.05, `体积变化过大：${once.length} → ${twice.length}`)
})

test('加密 PDF 走明确错误码分支（不静默产出损坏文件）', () => {
  const src = readFileSync(join(ROOT, 'src/lib/pdfprivacy.js'), 'utf8')
  assert.match(src, /ignoreEncryption:\s*false/)
  assert.match(src, /code = 'pdfEncrypted'/)
  assert.match(src, /updateMetadata:\s*false[\s\S]*updateMetadata:\s*false/)
  // load 与 save 都必须关 updateMetadata（否则 pdf-lib 会把 Producer/ModDate 补回来）
  const save = src.slice(src.indexOf('doc.save('))
  assert.ok(save.includes('updateMetadata: false'), 'save 未关闭 updateMetadata')
})
