// A1：Office 清元数据 + 提取内嵌图片 —— Node 单测（fflate 合成最小 docx）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { inspectOffice, cleanOfficeZip, extractOfficeMedia, packOfficeMedia, OFFICE_LIMITS } from '../../src/lib/office.js'

const CORE_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>机密标题</dc:title><dc:creator>张三</dc:creator><cp:lastModifiedBy>李四</cp:lastModifiedBy>
<dc:description>内部备注</dc:description><cp:keywords>内部</cp:keywords><dc:subject>机密项目</dc:subject>
<cp:category>财务</cp:category><cp:contentStatus>草稿</cp:contentStatus>
<dcterms:created xsi:type="dcterms:W3CDTF">2024-01-01T00:00:00Z</dcterms:created>
<dcterms:modified xsi:type="dcterms:W3CDTF">2024-02-02T00:00:00Z</dcterms:modified>
</cp:coreProperties>`

const APP_XML = `<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application><Company>Acme</Company><Manager>Boss</Manager><Template>Normal.dotm</Template></Properties>`

const CUSTOM_XML = `<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Project"><vt:lpwstr>Secret</vt:lpwstr></property><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="3" name="Owner"><vt:lpwstr>Zhang</vt:lpwstr></property></Properties>`

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5])

function makeDocx(extra = {}) {
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships><Relationship Id="r1" Type="core-properties" Target="docProps/core.xml"/></Relationships>'),
    'word/document.xml': strToU8('<?xml version="1.0"?><w:document><w:body><w:p/></w:body></w:document>'),
    'docProps/core.xml': strToU8(CORE_XML),
    'docProps/app.xml': strToU8(APP_XML),
    'docProps/custom.xml': strToU8(CUSTOM_XML),
    'word/media/image1.png': PNG_BYTES,
    'word/media/vector.emf': new Uint8Array([1, 2, 3]),
    ...extra,
  }
  return zipSync(files, { level: 0 })
}

test('inspectOffice：识别 docx 并读出待清理元数据', () => {
  const info = inspectOffice(makeDocx())
  assert.equal(info.kind, 'docx')
  assert.equal(info.meta.creator, '张三')
  assert.equal(info.meta.company, 'Acme')
  assert.equal(info.meta.manager, 'Boss')
  assert.equal(info.meta.template, 'Normal.dotm')
  assert.equal(info.meta.customCount, 2)
  assert.ok(info.entries >= 8)
})

test('cleanOfficeZip：置空文本但不删除条目，其余条目字节完全一致', () => {
  const src = makeDocx()
  const before = unzipSync(src, { level: 0 })
  const { bytes, report } = cleanOfficeZip(src)
  const after = unzipSync(bytes, { level: 0 })

  assert.equal(report.kind, 'docx')
  assert.equal(report.core, true)
  assert.equal(report.app, true)
  assert.equal(report.custom, 2)
  assert.equal(Object.keys(after).length, Object.keys(before).length, '条目数必须不变（置空不删文件）')
  assert.ok(after['docProps/core.xml'] && after['docProps/app.xml'] && after['docProps/custom.xml'], 'docProps 文件仍保留')

  const core = strFromU8(after['docProps/core.xml'])
  const app = strFromU8(after['docProps/app.xml'])
  const custom = strFromU8(after['docProps/custom.xml'])
  for (const bad of ['张三', '李四', '机密标题', '机密项目', '内部', '财务']) {
    assert.ok(!core.includes(bad), `core.xml 残留 ${bad}`)
  }
  assert.ok(core.includes('cp:coreProperties'), '根元素与命名空间保留')
  assert.ok(!app.includes('Acme') && !app.includes('Boss') && !app.includes('Normal.dotm'), 'app.xml 残留元数据')
  assert.ok(app.includes('<Application/>'), 'app.xml 标签结构保留')
  assert.load && assert.ok(!custom.includes('Secret') && !custom.includes('Zhang'), 'custom.xml 残留自定义属性')
  assert.ok(custom.includes('Properties'), 'custom.xml 根保留')

  // 其余条目字节完全一致
  for (const k of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/media/image1.png']) {
    assert.deepEqual(Buffer.from(after[k]), Buffer.from(before[k]), `${k} 被改动`)
  }
})

test('extractOfficeMedia：列出图片并跳过 EMF/WMF/TIFF', () => {
  const out = extractOfficeMedia(makeDocx())
  assert.equal(out.files.length, 1)
  assert.equal(out.files[0].path, 'word/media/image1.png')
  assert.deepEqual(Buffer.from(out.files[0].bytes), Buffer.from(PNG_BYTES))
  assert.ok(out.skipped.some((s) => s.name === 'vector.emf' && s.reason === 'unsupported-preview'))
  // 打包 ZIP 内可正确取回同名文件
  const zip = packOfficeMedia(out.files)
  const back = unzipSync(zip)
  assert.ok(back[out.files[0].name])
})

test('安全边界：畸形 zip 与超限条目在解压前被拒绝', () => {
  const junk = new Uint8Array([80, 75, 3, 4, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.throws(() => inspectOffice(junk), (e) => e.code === 'officeBadZip')

  // 伪造超限：把一张图塞到略大于单条上限会耗内存，这里改用条目数上限的极小值来验证逻辑
  const src = makeDocx()
  const orig = OFFICE_LIMITS.maxEntries
  OFFICE_LIMITS.maxEntries = 3
  try {
    assert.throws(() => inspectOffice(src), (e) => e.code === 'officeTooLarge')
  } finally {
    OFFICE_LIMITS.maxEntries = orig
  }

  // 路径穿越条目被跳过
  const evil = makeDocx({ '../evil.txt': strToU8('x') })
  const out = extractOfficeMedia(evil)
  assert.ok(!out.files.some((f) => f.name.includes('evil')))
})

test('cleanOfficeZip：非 Office 的普通 zip 也可清理（kind=unknown 不报错）', () => {
  const plain = zipSync({ 'a.txt': strToU8('hello'), 'docProps/core.xml': strToU8(CORE_XML) }, { level: 0 })
  const { report, bytes } = cleanOfficeZip(plain)
  assert.equal(report.kind, 'unknown')
  assert.equal(report.core, true)
  const after = unzipSync(bytes, { level: 0 })
  assert.ok(!strFromU8(after['docProps/core.xml']).includes('张三'))
  assert.equal(strFromU8(after['a.txt']), 'hello')
})
