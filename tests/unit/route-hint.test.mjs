import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hintsForFiles, allHintRoutes } from '../../src/lib/route-hint.js'
import { getByRoute } from '../../src/lib/tool-registry.js'
import { stageFiles, consumeStagedFiles, peekStagedFiles } from '../../src/lib/drop-files.js'
import { SHELL_MESSAGES } from '../../src/lib/i18n.shell.js'
import { tFor } from '../../src/lib/i18n.dev.js'
import { LOCALE_ORDER } from '../../src/lib/i18n.js'

test('智能推荐：6 类常见文件首选工序命中率 100%', () => {
  const cases = [
    ['report.zip', '/zip-extract'],
    ['年度报表.pdf', '/pdf-compress'],
    ['photo.png', '/image-convert'],
    ['clip.mp4', '/media-convert'],
    ['voice.mp3', '/media-convert'],
    ['notes.md', '/doc-convert'],
  ]
  for (const [name, expected] of cases) {
    const h = hintsForFiles([name])
    assert.equal(h.actions.length >= 2, true, name)
    assert.equal(h.actions[0].route, expected, name)
    assert.ok(h.actions[0].confidence >= 0.9, name)
    assert.equal(h.mixed, false, name)
    assert.deepEqual(h.files, [name])
  }
})

test('智能推荐：多义扩展名按置信度给出候选，路由与五语理由均真实存在', () => {
  const h = hintsForFiles(['bundle.zip'])
  assert.deepEqual(h.actions.map((a) => a.route), ['/zip-extract', '/archive-repair', '/hash'])
  for (const a of allHintRoutes()) assert.ok(getByRoute(a.split('?')[0]), `候选路由不存在：${a}`)
  const keys = new Set()
  for (const a of h.actions) {
    assert.ok(a.confidence > 0 && a.confidence <= 1)
    keys.add(a.reasonKey)
    keys.add(a.titleKey)
  }
  for (const locale of LOCALE_ORDER) {
    for (const k of keys) {
      assert.ok(tFor(k, locale), `${locale} 缺词条 ${k}`)
    }
  }
  for (const pack of Object.values(SHELL_MESSAGES)) {
    for (const a of h.actions) assert.ok(pack.shell[a.reasonKey.slice(6)])
  }
})

test('智能推荐：混合文件按类型分组并优先推荐批量队列', () => {
  const h = hintsForFiles(['a.pdf', 'b.png', 'c.zip'])
  assert.equal(h.mixed, true)
  assert.equal(h.groups.length, 3)
  assert.equal(h.actions[0].route, '/batch')
  assert.ok(h.actions[0].confidence >= 0.95)
  assert.deepEqual(h.files, ['a.pdf', 'b.png', 'c.zip'])
  assert.equal(hintsForFiles([]).actions.length, 0)
})

test('拖放暂存：仅内存、一次性消费、peek 不清除', () => {
  assert.equal(consumeStagedFiles(), null)
  assert.equal(stageFiles([]), undefined)
  assert.equal(peekStagedFiles(), null)
  stageFiles(['a.pdf', 'b.png'])
  assert.deepEqual(peekStagedFiles(), ['a.pdf', 'b.png'])
  assert.deepEqual(consumeStagedFiles(), ['a.pdf', 'b.png'])
  assert.equal(consumeStagedFiles(), null)
})

test('智能推荐：每个候选目标视图都真实消费暂存文件（不允许静默丢文件）', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const routerSrc = readFileSync(root + 'src/router/index.js', 'utf8')
  const toFile = {}
  for (const m of routerSrc.matchAll(/'([A-Za-z0-9_]+\.vue)':\s*'(\/[^']*)'/g)) toFile[m[2]] = m[1]

  // 独立路由视图多为薄壳：跟随 import 找到真正实现组件（parts/ 或同目录视图）
  const resolveImpl = (relPath) => {
    const src = readFileSync(root + 'src/views/' + relPath, 'utf8')
    if (src.includes('consumeStagedFiles')) return { path: relPath, src }
    const m = src.match(/from '\.\/((?:parts\/)?[A-Za-z0-9_.]+\.vue)'/)
    if (!m) return null
    const next = m[1]
    return { path: next, src: readFileSync(root + 'src/views/' + next, 'utf8') }
  }

  for (const route of allHintRoutes()) {
    const [base] = route.split('?')
    const file = toFile[base]
    assert.ok(file, `推荐路由未在路由表登记：${base}`)
    const impl = resolveImpl(file)
    assert.ok(impl, `视图缺失：${file}`)
    assert.ok(impl.src.includes('consumeStagedFiles'), `${impl.path} 未消费暂存文件`)
  }
})
