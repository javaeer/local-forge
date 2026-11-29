// 功能门（pro-gate）开源版默认实现单测。
// 守住契约：中性、工作流级单一开关、isPro 恒 false —— 私有版覆盖本模块时不影响这些测试
// （本测试针对 src/lib/pro-gate.js 的开源实现）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PRO_FEATURES, isPro, can } from '../../src/lib/pro-gate.js'

test('PRO_FEATURES 列出预期的 Pro 工作流能力且不可变', () => {
  assert.deepEqual([...PRO_FEATURES], ['recipe-pipeline', 'custom-presets', 'stream-large', 'video-ai-reblur'])
  assert.ok(Object.isFrozen(PRO_FEATURES))
})

test('开源版功能门：isPro 恒 false，所有 Pro 能力统一由 isPro 驱动', () => {
  assert.equal(isPro(), false)
  for (const f of PRO_FEATURES) assert.equal(can(f), isPro(), `${f} 必须等于 isPro()（工作流级单一开关）`)
  assert.equal(can('unknown-feature'), true, '非 Pro 能力恒开放')
  assert.equal(can(), true)
})
