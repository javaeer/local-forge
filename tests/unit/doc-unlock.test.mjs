// 本地密码恢复工作台 · 单元测试
// 覆盖：keyfinder 算法自检向量、detect 分派、纸锁移除纯逻辑、hash 导出、五语词条。
// 注意：Worker / CrackEngine 不在 Node 单测（无 Worker），由 e2e 覆盖。
import test from 'node:test'
import assert from 'node:assert/strict'
import { runSelfTest } from '../../src/lib/recover/selftest.js'
import { detectFile, exportHash, extractVerifyParams, verifyOne, COMMON, RECOVER_KINDS } from '../../src/lib/recover/index.js'
import {
  stripOoxmlProtectionXml, isOoxmlName, isProtectionPart,
  analyzeZipFlags, clearZipEncryptionFlag, looksLikeFakeEncryption,
} from '../../src/lib/recover/paperlock-core.js'
import { DOCUNLOCK_MESSAGES } from '../../src/lib/i18n.docunlock.js'
import { TOOLS_REGISTRY, validateRegistry } from '../../src/lib/tool-registry.js'
import { zipSync, strToU8 } from 'fflate'

/* ---------- 1. 算法自检向量 ---------- */
test('keyfinder 加密核心自检全部通过（MD5/RC4/SHA512/各格式 verifier）', () => {
  const r = runSelfTest()
  assert.equal(r.fail, 0, r.lines.join('\n'))
  assert.ok(r.pass >= 20)
})

/* ---------- 2. detect 分派 ---------- */
test('detectFile 识别空 ZIP 且不崩', () => {
  const z = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  const r = detectFile(z, 'empty.zip')
  assert.equal(r.ok, true)
  assert.equal(r.kind, 'none')
  assert.equal(r.canPaperLock, false) // 未加密的 ZIP 没有可移除的纸锁
  assert.ok(RECOVER_KINDS.includes(r.kind))
})

test('detectFile 识别未知文件', () => {
  const r = detectFile(new Uint8Array([1, 2, 3]), 'x.bin')
  assert.equal(r.kind, 'no')
  assert.equal(r.canRecover, false)
  assert.equal(r.canPaperLock, false)
})

test('detectFile 识别无保护的 PDF', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF')
  const r = detectFile(pdf, 'plain.pdf')
  assert.equal(r.encrypted, false)
  assert.equal(r.kind, 'none')
})

/* ---------- 3. 纸锁纯逻辑 ---------- */
test('OOXML 保护节点移除（documentProtection/sheetProtection/命名空间）', () => {
  const xml = '<?xml version="1.0"?><w:settings><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>'
  const r = stripOoxmlProtectionXml(xml)
  assert.equal(r.removed, 1)
  assert.ok(!r.xml.includes('documentProtection'))
  assert.ok(r.xml.includes('<w:settings>'))
})

test('OOXML 多节点 & 成对标签移除', () => {
  const xml = '<workbook><workbookProtection lockStructure="1"/><sheets><sheetProtection password="x"></sheetProtection></sheets></workbook>'
  const r = stripOoxmlProtectionXml(xml)
  assert.ok(r.removed >= 2)
  assert.ok(!/workbookProtection|sheetProtection/.test(r.xml))
})

test('OOXML 非保护内容原样保留', () => {
  const xml = '<a><b>hello</b></a>'
  const r = stripOoxmlProtectionXml(xml)
  assert.equal(r.removed, 0)
  assert.equal(r.xml, xml)
})

test('isOoxmlName / isProtectionPart 分派正确', () => {
  assert.equal(isOoxmlName('report.DOCX'), true)
  assert.equal(isOoxmlName('data.zip'), false)
  assert.equal(isProtectionPart('word/settings.xml'), true)
  assert.equal(isProtectionPart('xl/worksheets/sheet3.xml'), true)
  assert.equal(isProtectionPart('ppt/media/image1.png'), false)
})

test('analyzeZipFlags 解析普通 ZIP（无加密标志）', () => {
  // 构造一个最小 ZIP：local header + central + EOCD
  const enc = new TextEncoder()
  const name = enc.encode('a.txt')
  const local = new Uint8Array(30 + name.length)
  local[0] = 0x50; local[1] = 0x4b; local[2] = 0x03; local[3] = 0x04
  local[8] = 0; local[9] = 0 // gpf=0（未加密）
  local[10] = 0; local[11] = 0 // method=store
  local[26] = name.length; local[27] = 0
  local.set(name, 30)
  const central = new Uint8Array(46 + name.length)
  central[0] = 0x50; central[1] = 0x4b; central[2] = 0x01; central[3] = 0x02
  central[8] = 0; central[9] = 0
  central[10] = 0; central[11] = 0
  central[28] = name.length; central[29] = 0
  central.set(name, 46)
  const eocd = new Uint8Array(22)
  eocd[0] = 0x50; eocd[1] = 0x4b; eocd[2] = 0x05; eocd[3] = 0x06
  eocd[8] = 1; eocd[10] = 1
  const cdOff = local.length
  eocd[16] = cdOff & 0xff; eocd[17] = (cdOff >> 8) & 0xff; eocd[18] = (cdOff >> 16) & 0xff; eocd[19] = (cdOff >> 24) & 0xff
  const all = new Uint8Array(local.length + central.length + eocd.length)
  all.set(local, 0); all.set(central, local.length); all.set(eocd, local.length + central.length)
  const info = analyzeZipFlags(all)
  assert.equal(info.ok, true)
  assert.equal(info.count, 1)
  assert.equal(info.encryptedCount, 0)
})

test('clearZipEncryptionFlag 清除 bit0（伪加密标志）', () => {
  // 同上，但 local/central gpf bit0 = 1
  const enc = new TextEncoder()
  const name = enc.encode('b.txt')
  const local = new Uint8Array(30 + name.length)
  local[0] = 0x50; local[1] = 0x4b; local[2] = 0x03; local[3] = 0x04
  local[6] = 1 // gpf bit0
  local[10] = 0; local[11] = 0
  local[28] = 0 // csize=0（空内容，便于无解压验证之外的纯逻辑测）
  local[26] = name.length; local[27] = 0
  local.set(name, 30)
  const central = new Uint8Array(46 + name.length)
  central[0] = 0x50; central[1] = 0x4b; central[2] = 0x01; central[3] = 0x02
  central[8] = 1 // gpf bit0
  central[10] = 0; central[11] = 0
  central[28] = name.length; central[29] = 0
  central.set(name, 46)
  const eocd = new Uint8Array(22)
  eocd[0] = 0x50; eocd[1] = 0x4b; eocd[2] = 0x05; eocd[3] = 0x06
  eocd[8] = 1; eocd[10] = 1
  const cdOff = local.length
  eocd[16] = cdOff & 0xff; eocd[17] = (cdOff >> 8) & 0xff; eocd[18] = (cdOff >> 16) & 0xff; eocd[19] = (cdOff >> 24) & 0xff
  const all = new Uint8Array(local.length + central.length + eocd.length)
  all.set(local, 0); all.set(central, local.length); all.set(eocd, local.length + central.length)
  const before = analyzeZipFlags(all)
  assert.equal(before.encryptedCount, 1)
  assert.equal(looksLikeFakeEncryption(before), true)
  const r = clearZipEncryptionFlag(all)
  assert.equal(r.ok, true)
  assert.equal(r.cleared, 2) // local + central
  const after = analyzeZipFlags(r.bytes)
  assert.equal(after.encryptedCount, 0)
})

/* ---------- 4. hash 导出 ---------- */
test('exportHash 老 Office 拼装 $oldoffice$0', () => {
  const info = {
    recover: 'password',
    salt: new Uint8Array(16).fill(0xab),
    encVerifier: new Uint8Array(16).fill(0xcd),
    encVerifierHash: new Uint8Array(20).fill(0xef),
  }
  const h = exportHash(new Uint8Array(0), info, 'test.doc')
  assert.match(h, /^\$oldoffice\$0\$/)
  assert.equal(h.split('$').length, 6)
  assert.match(h, /\$(?:ab){16}\$/)
})

test('exportHash 不支持的格式返回 null', () => {
  assert.equal(exportHash(new Uint8Array(0), { recover: 'no' }, 'x.bin'), null)
})

/* ---------- 5. verifyOne 参数抽取 ---------- */
test('extractVerifyParams 抽出 makeVerifier 参数', () => {
  const info = { mode: 'agile', salt: new Uint8Array(16), encVerifier: new Uint8Array(16), encVerifierHash: new Uint8Array(32), spinCount: 1000, hashAlg: 'SHA512', keyBytes: 32, zip: { a: 1 } }
  const p = extractVerifyParams(info)
  assert.equal(p.mode, 'agile')
  assert.equal(p.spinCount, 1000)
  assert.equal(p.hashAlg, 'SHA512')
  assert.deepEqual(p.zip, { a: 1 })
})

/* ---------- 6. 五语 & Registry ---------- */
test('doc-unlock 五语词条齐全', () => {
  const langs = ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES']
  for (const l of langs) {
    const m = DOCUNLOCK_MESSAGES[l]
    assert.ok(m, `${l} 缺失`)
    assert.ok(m.docUnlock && m.docUnlock.title && m.docUnlock.verdict, `${l} docUnlock 词条不全`)
    for (const k of RECOVER_KINDS) assert.ok(m.docUnlock.verdict[k], `${l} verdict.${k} 缺失`)
    assert.ok(m.nav.docUnlock, `${l} nav 缺失`)
  }
})

test('doc-unlock 已在 Registry 注册且能力字段正确', () => {
  const t = TOOLS_REGISTRY.find((x) => x.id === 'doc-unlock')
  assert.ok(t)
  assert.equal(t.route, '/doc-unlock')
  assert.equal(t.networkPolicy, 'local-only')
  assert.equal(t.engine, 'pure-js')
  assert.equal(validateRegistry().length, 0)
})

test('内置词表非空且含常见弱口令', () => {
  assert.ok(COMMON.length > 50)
  assert.ok(COMMON.includes('123456'))
  assert.ok(COMMON.includes('password'))
})


/* ---------- 7. 纸锁误判修复（OOXML 保护 / ZIP 伪加密 / 空密码权限锁） ---------- */
test('detectFile 识别 OOXML 纸锁并标记 kind=paper', () => {
  const base = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'word/document.xml': strToU8('<w:document/>'),
  }
  const prot = zipSync({
    ...base,
    'word/settings.xml': strToU8('<w:settings><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>'),
  })
  const r = detectFile(prot, 'protected.docx')
  assert.equal(r.kind, 'paper')
  assert.equal(r.paperKind, 'ooxml')
  assert.equal(r.canRecover, false)
  assert.equal(r.canPaperLock, true)

  const plain = zipSync({ ...base, 'word/settings.xml': strToU8('<w:settings></w:settings>') })
  const p = detectFile(plain, 'plain.docx')
  assert.equal(p.kind, 'none')
  assert.equal(p.canPaperLock, false)
})

test('detectFile 识别 ZIP 伪加密为纸锁（不引导去恢复密码）', () => {
  const zip = zipSync({ 'a.txt': strToU8('hello fake encryption') })
  const fake = new Uint8Array(zip)
  fake[6] |= 1
  for (let i = 0; i < fake.length - 4; i++) {
    if (fake[i] === 0x50 && fake[i + 1] === 0x4b && fake[i + 2] === 0x01 && fake[i + 3] === 0x02) fake[i + 8] |= 1
  }
  const r = detectFile(fake, 'fake.zip')
  assert.equal(r.kind, 'paper')
  assert.equal(r.paperKind, 'zip-fake')
  assert.equal(r.canRecover, false)
  assert.equal(r.canPaperLock, true)
})

test('extractVerifyParams 深拷贝为纯数据（可 structuredClone，防 Vue Proxy 克隆失败）', () => {
  const sub = { salt: new Uint8Array([1, 2, 3]), nested: { a: 1 } }
  const proxy = new Proxy(sub, {})
  const p = extractVerifyParams({ mode: 'zip-aes', zipaes: proxy, salt: new Uint8Array([9]) })
  assert.notEqual(p.zipaes, proxy)
  assert.notEqual(p.zipaes.nested, sub.nested)
  assert.ok(p.zipaes.salt instanceof Uint8Array)
  assert.deepEqual(Array.from(p.zipaes.salt), [1, 2, 3])
  assert.doesNotThrow(() => structuredClone(p))
})

test('doc-unlock 五语错误码词条齐全', () => {
  const codes = ['notOoxml', 'noProtection', 'zipStructure', 'zipNoEncryption', 'zipNotFake', 'zipEmpty',
    'zipVerifyFailed', 'pdfNotEncrypted', 'pdfNeedsPassword', 'pdfDecryptFailed', 'wrongPassword',
    'decryptUnsupported', 'decryptFailed', 'unsupported']
  for (const l of ['zh-CN', 'en', 'ja-JP', 'ko-KR', 'es-ES']) {
    const m = DOCUNLOCK_MESSAGES[l].docUnlock
    assert.ok(m.paperOkOoxml && m.paperOkZip && m.paperOkPdf && m.decryptOk, `${l} 纸锁/解密文案缺失`)
    for (const c of codes) assert.ok(m.errCodes[c], `${l} errCodes.${c} 缺失`)
  }
})
