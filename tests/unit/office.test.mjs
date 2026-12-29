// A1：Office 清元数据 + 提取内嵌图片 —— Node 单测（fflate 合成最小 docx）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { inspectOffice, cleanOfficeZip, extractOfficeMedia, packOfficeMedia, OFFICE_LIMITS, stripOfficeComments } from '../../src/lib/office.js'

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


// ---------- M3/A4：删除 docx 批注（仅批注，不改正文与修订） ----------
const COMMENTS_XML = '<?xml version="1.0"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="张三" w:date="2024-01-01T00:00:00Z"><w:p><w:r><w:t>批注一</w:t></w:r></w:p></w:comment><w:comment w:id="1" w:author="李四" w:date="2024-01-02T00:00:00Z"><w:p><w:r><w:t>批注二</w:t></w:r></w:p></w:comment></w:comments>'
const PEOPLE_XML = '<?xml version="1.0"?><w15:people xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"><w15:person w15:author="张三"/><w15:person w15:author="李四"/></w15:people>'
const DOC_WITH_COMMENTS = '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>保留文本</w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t>被批注的句子</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:ins w:id="5" w:author="王五"><w:r><w:t>新增文字</w:t></w:r></w:ins><w:commentRangeStart w:id="1"></w:commentRangeStart><w:r><w:t>第二段</w:t></w:r><w:commentRangeEnd w:id="1"></w:commentRangeEnd><w:r><w:rPr><w:b/></w:rPr><w:commentReference w:id="1"/></w:r></w:p></w:body></w:document>'
const DOC_COMMENTS_EXPECTED = '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>保留文本</w:t></w:r><w:r><w:t>被批注的句子</w:t></w:r><w:ins w:id="5" w:author="王五"><w:r><w:t>新增文字</w:t></w:r></w:ins><w:r><w:t>第二段</w:t></w:r></w:p></w:body></w:document>'
const CT_WITH_COMMENTS = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/people.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.people+xml"/></Types>'
const DOC_RELS_WITH_COMMENTS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/people" Target="people.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'

function makeCommentDocx() {
  return zipSync({
    '[Content_Types].xml': strToU8(CT_WITH_COMMENTS),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships><Relationship Id="r1" Type="core-properties" Target="docProps/core.xml"/></Relationships>'),
    'word/document.xml': strToU8(DOC_WITH_COMMENTS),
    'word/comments.xml': strToU8(COMMENTS_XML),
    'word/commentsExtended.xml': strToU8('<?xml version="1.0"?><w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"/>'),
    'word/people.xml': strToU8(PEOPLE_XML),
    'word/_rels/document.xml.rels': strToU8(DOC_RELS_WITH_COMMENTS),
    'word/styles.xml': strToU8('<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>'),
    'docProps/core.xml': strToU8(CORE_XML),
  }, { level: 0 })
}

test('stripOfficeComments：删批注部件与锚点，正文与修订标记原样保留', () => {
  const src = makeCommentDocx()
  const before = unzipSync(src, { level: 0 })
  const res = stripOfficeComments(src)
  assert.equal(res.kind, 'docx')
  assert.equal(res.unchanged, false)
  assert.equal(res.removed.comments, 2)
  assert.deepEqual(res.removed.parts, ['word/comments.xml', 'word/commentsExtended.xml', 'word/people.xml'])
  assert.equal(res.removed.markers, 6)
  assert.equal(res.skipped.length, 0)

  const after = unzipSync(res.bytes, { level: 0 })
  for (const p of res.removed.parts) assert.ok(!(p in after), `${p} 应被删除`)

  const doc = strFromU8(after['word/document.xml'])
  assert.ok(!/commentRange/.test(doc), '批注范围标记残留')
  assert.ok(!/commentReference/.test(doc), '批注引用残留')
  assert.equal(doc, DOC_COMMENTS_EXPECTED, '正文文本与 w:ins 修订标记应原样保留')

  const rels = strFromU8(after['word/_rels/document.xml.rels'])
  assert.ok(!/comments\.xml|people\.xml/.test(rels), 'rels 仍引用批注部件')
  assert.ok(rels.includes('Target="styles.xml"') && rels.includes('rId3'), '无关关系必须保留')

  const ct = strFromU8(after['[Content_Types].xml'])
  assert.ok(!/comments\.xml|people\.xml/.test(ct), 'Content_Types 仍声明批注部件')
  assert.ok(ct.includes('/word/document.xml') && ct.includes('Extension="xml"'), '无关声明必须保留')

  for (const k of ['word/styles.xml', 'docProps/core.xml', '_rels/.rels']) {
    assert.deepEqual(Buffer.from(after[k]), Buffer.from(before[k]), `${k} 被改动`)
  }
})

test('stripOfficeComments：无批注时原样返回（幂等）', () => {
  const plain = makeDocx()
  const res = stripOfficeComments(plain)
  assert.equal(res.unchanged, true)
  assert.equal(res.kind, 'docx')
  assert.deepEqual(res.removed, { parts: [], markers: 0, comments: 0 })
  assert.deepEqual(Buffer.from(res.bytes), Buffer.from(plain), '无批注必须原样返回')

  const once = stripOfficeComments(makeCommentDocx())
  const twice = stripOfficeComments(once.bytes)
  assert.equal(twice.unchanged, true, '处理一次后再次调用应无改动')
  assert.equal(twice.removed.parts.length, 0)
  assert.deepEqual(Buffer.from(twice.bytes), Buffer.from(once.bytes))
})

test('stripOfficeComments：xlsx 带批注只记 skipped 不改文件', () => {
  const xlsx = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook/>'),
    'xl/comments1.xml': strToU8('<?xml version="1.0"?><comments/>'),
  }, { level: 0 })
  const res = stripOfficeComments(xlsx)
  assert.equal(res.kind, 'xlsx')
  assert.equal(res.unchanged, true)
  assert.deepEqual(res.removed, { parts: [], markers: 0, comments: 0 })
  assert.deepEqual(res.skipped, [{ name: 'xl/comments1.xml', reason: 'only-docx' }])
  assert.deepEqual(Buffer.from(res.bytes), Buffer.from(xlsx), 'xlsx 字节必须不变')
})
