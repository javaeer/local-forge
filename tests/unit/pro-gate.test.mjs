// 功能门（pro-gate）开源版默认实现单测。
// 守住契约：中性、全开、isPro 恒 false —— 私有版覆盖本模块时不影响这些测试
// （本测试针对 src/lib/pro-gate.js 的开源实现）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PRO_FEATURES, isPro, can } from '../../src/lib/pro-gate.js'

test('PRO_FEATURES 列出预期的私有功能标识且不可变', () => {
  assert.deepEqual([...PRO_FEATURES], ['recipe-pipeline', 'custom-presets', 'stream-large', 'video-ai-reblur'])
  assert.ok(Object.isFrozen(PRO_FEATURES))
})

test('开源版功能门：isPro 恒 false，L3 AI 锁定，其余功能恒 true', () => {
  assert.equal(isPro(), false)
  assert.equal(can('video-ai-reblur'), false, 'L3 AI 人脸打码在开源版不挂载')
  for (const f of PRO_FEATURES.filter((x) => x !== 'video-ai-reblur')) assert.equal(can(f), true)
  assert.equal(can('unknown-feature'), true)
  assert.equal(can(), true)
})
