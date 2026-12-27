// B2：PDF AES-256 加密（qpdf WASM）—— 纯函数与内核能力静态断言，零浏览器。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildEncryptArgs, resolveEncryptPasswords } from '../../src/lib/recover/qpdf.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

test('buildEncryptArgs：精确参数与权限位映射', () => {
  assert.deepEqual(
    buildEncryptArgs({ user: 'u', owner: 'o', bits: 256, allowPrint: true, allowModify: false, allowExtract: true }),
    ['--encrypt', 'u', 'o', '256', '--print=full', '--modify=none', '--extract=y', '--', '/in.pdf', '/out.pdf'],
  )
  assert.deepEqual(
    buildEncryptArgs({ user: 'u', owner: 'o', bits: 128, allowPrint: false, allowModify: true, allowExtract: false }),
    ['--encrypt', 'u', 'o', '128', '--print=none', '--modify=all', '--extract=n', '--', '/in.pdf', '/out.pdf'],
  )
  // bits 只接受 128/256，其余一律 256
  assert.equal(buildEncryptArgs({ user: 'u', owner: 'o', bits: 512 })[3], '256')
  assert.equal(buildEncryptArgs({ user: 'u', owner: 'o', bits: 999 })[3], '256')
})

test('resolveEncryptPasswords：空密码组合与自动补所有者密码', () => {
  const empty = resolveEncryptPasswords({})
  assert.deepEqual(empty, { user: '', owner: '', ownerAuto: false })
  const custom = resolveEncryptPasswords({ user: 'a', owner: 'b' })
  assert.deepEqual(custom, { user: 'a', owner: 'b', ownerAuto: false })
  const auto = resolveEncryptPasswords({ user: 'pw123' })
  assert.equal(auto.user, 'pw123')
  assert.equal(auto.ownerAuto, true)
  assert.match(auto.owner, /^[0-9a-f]{32}$/, '自动所有者密码应为 32 位 hex')
  const auto2 = resolveEncryptPasswords({ user: 'pw123' })
  assert.notEqual(auto.owner, auto2.owner, '每次应生成不同随机密码')
})

test('qpdf 封装：加密走串行队列且 wasm 编译了 --encrypt', () => {
  const src = readFileSync(join(ROOT, 'src/lib/recover/qpdf.js'), 'utf8')
  const enc = src.slice(src.indexOf('export async function qpdfEncrypt'))
  assert.ok(enc.includes('serialized(async'), 'qpdfEncrypt 未走串行队列（并发会覆盖 /in.pdf）')
  assert.ok(enc.includes('callMain(args)'), 'qpdfEncrypt 未调用 qpdf 主入口')
  assert.ok(enc.includes("errCode('pdfEncryptFailed'"), '缺少 pdfEncryptFailed 错误码')
  const wasm = join(ROOT, 'public/qpdf/qpdf.wasm')
  if (existsSync(wasm)) {
    const buf = readFileSync(wasm).toString('latin1')
    assert.ok(buf.includes('--encrypt'), 'qpdf.wasm 未编译 --encrypt（内核被替换？）')
    assert.ok(buf.includes('--modify') && buf.includes('--extract'), 'qpdf.wasm 缺少权限 flag')
  }
})
